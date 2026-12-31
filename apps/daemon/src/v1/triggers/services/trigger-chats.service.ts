import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';
import type { Subscription } from 'rxjs';

import type { RunItemEvent } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { OutsideReplyBroker } from '../../agents/services/outside-reply.broker';
import { combinedAnswer } from '../../agents/utils/card-questions';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { isFolderGone } from '../../agents/utils/turn-folder';
import { THIS_MAC_PLACE } from '../../machines/machines.types';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import type { Run } from '../../runs/entity/run.entity';
import { isTerminalRunStatus } from '../../runs/runs.types';
import { TaskRunsService } from '../../tasks/services/task-runs.service';
import {
  scheduleFireFolder,
  taskWorktreesRoot,
} from '../../tasks/utils/task-worktree';
import { AnswerImagesService } from '../../teams/services/answer-images.service';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import { TriggerThreadDao } from '../dao/trigger-thread.dao';
import type { StartTriggerRunInput } from '../dto/triggers.dto';
import type { MessageTrigger } from '../entity/message-trigger.entity';
import type { TriggerCard } from '../entity/trigger-card.entity';
import { TriggerMessage } from '../entity/trigger-message.entity';
import type { TriggerOwner } from '../entity/trigger-owner.entity';
import { TriggerThread } from '../entity/trigger-thread.entity';
import {
  DIRECT_PLACE,
  type DueTriggerStart,
  type InboundMessage,
  type InboundPress,
  type InboundStop,
  SOURCE_NAME,
  TRIGGER_STALE_MS,
  TriggerPostError,
  type TriggerSender,
  type TriggerSource,
  type TriggerView,
} from '../triggers.types';
import { type ThreadContext, triggerPrompt } from '../utils/trigger-prompt';
import {
  isWorking,
  triggerBranchName,
  triggerTitle,
} from '../utils/trigger-start';
import { TriggerGate } from './trigger-gate';
import { TriggerPorts } from './trigger-ports.registry';
import { TriggerPresenceService } from './trigger-presence.service';
import {
  GO_ON,
  NO_LONGER_NEEDED,
  TriggerRepliesService,
} from './trigger-replies.service';
import { TriggerSendersService } from './trigger-senders.service';
import { TriggersService } from './triggers.service';

/** The wait before a chat that took no message, or a source that took no reply, is asked again. */
const AGAIN_MS = 5_000;

/** Refusals that end by themselves: the message waits. */
const WAITS: ReadonlySet<string> = new Set([
  'RUN_BUSY',
  'RUN_AWAITS_ANSWER',
  'RUN_AWAITS_SIGN_IN',
]);

const SWITCHED_OFF =
  'What started this chat was switched off or changed in Geniro, so nothing from this thread reaches the agent. Go on with the chat in Geniro.';

const QUOTE_CHARS = 200;

/** What stands in the place of Run and Skip once Stop took the message with it. */
function notRun(text: string): TriggerView {
  return {
    kind: 'note',
    text: `Stopped, so this is not run: “${text.slice(0, QUOTE_CHARS)}”`,
  };
}

const SHOWN_KINDS: ReadonlySet<string> = new Set([
  'task_list',
  'message_read',
  'approval_verdict',
]);

/** Whether a row moves what a conversation shows while its chat works; the user's own words can make the turn theirs alone. */
function movesShown({ kind, role }: RunItemEvent['item']): boolean {
  return SHOWN_KINDS.has(kind) || (kind === 'message' && role === 'user');
}

/** A message ready to go to the agent, and how far its thread was read for it. */
interface AgentWords {
  prompt: string;
  readTo: string | null;
  remarks: number;
}

function broughtAlong({ remarks }: AgentWords): string {
  return remarks === 0
    ? ''
    : ` · with ${remarks} other message${remarks === 1 ? '' : 's'} of its thread to read`;
}

/**
 * The owner's messages and presses, turned into chats, answers and
 * permissions. Nothing here acts before {@link TriggerSendersService.admits}
 * said yes to its sender; a stranger's is dropped without a trace or a reply.
 */
@Injectable()
export class TriggerChatsService
  implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(TriggerChatsService.name);
  /** The starts this process is making: main must not collect their worktrees. */
  private readonly making = new Set<string>();
  private readonly work = new KeyedChain();
  /** The conversation of each chat started from one. */
  private readonly threadOf = new Map<string, string>();
  /** The chats being made, whose agent may ask for its tools before their conversation knows them. */
  private readonly opening = new Set<string>();
  private readonly again = new Map<string, NodeJS.Timeout>();
  private readonly subscriptions: Subscription[] = [];
  private loaded: Promise<void> | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly dao: TriggerThreadDao,
    private readonly triggers: TriggersService,
    private readonly senders: TriggerSendersService,
    private readonly ports: TriggerPorts,
    private readonly gate: TriggerGate,
    private readonly replies: TriggerRepliesService,
    private readonly presence: TriggerPresenceService,
    private readonly projects: ProjectDao,
    private readonly runs: RunDao,
    private readonly items: ItemDao,
    private readonly taskRuns: TaskRunsService,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly answers: AnswerImagesService,
    private readonly approvals: ApprovalRegistry,
    private readonly bus: AgentEventBus,
    private readonly outsideReplies: OutsideReplyBroker,
  ) {}

  onModuleInit(): void {
    this.outsideReplies.install({
      offers: (runId) => this.threadOf.has(runId) || this.opening.has(runId),
      reply: async (runId, text) => {
        const threadId = this.threadOf.get(runId);
        return threadId === undefined
          ? {
              status: 'refused',
              reason: 'this chat is not answered outside Geniro now',
            }
          : this.replies.answerNow(threadId, text);
      },
    });
    this.subscriptions.push(
      this.bus.allStatuses().subscribe(({ runId, status, awaiting }) => {
        const threadId = this.threadOf.get(runId);
        if (threadId === undefined) {
          return;
        }
        if (
          awaiting !== undefined ||
          (status !== null &&
            status !== undefined &&
            isTerminalRunStatus(status))
        ) {
          this.attend(threadId);
        } else if (status === 'running') {
          this.presence.refresh(threadId);
        }
      }),
      this.bus.all().subscribe(({ runId, item }) => {
        const threadId = movesShown(item)
          ? this.threadOf.get(runId)
          : undefined;
        if (threadId !== undefined) {
          this.presence.refresh(threadId);
        }
      }),
      this.bus.allDeleted().subscribe((runId) => {
        const threadId = this.threadOf.get(runId);
        if (this.threadOf.delete(runId)) {
          void this.forgetChat(threadId!, runId).catch(
            this.report('forget a chat'),
          );
        }
      }),
    );
    this.ports.onBack(() => {
      void this.catchUp().catch(this.report('catch up'));
    });
  }

  onApplicationBootstrap(): void {
    void this.load().catch(this.report('read the conversations'));
  }

  onModuleDestroy(): void {
    for (const subscription of this.subscriptions) {
      subscription.unsubscribe();
    }
    for (const timer of this.again.values()) {
      clearTimeout(timer);
    }
  }

  /** Take a message. Settles once it is kept, so its source may be told it arrived. */
  async receive(message: InboundMessage): Promise<void> {
    const { source, sender } = message;
    await this.gate.run(source, async () => {
      if (
        !(await this.claims(message)) &&
        (await this.senders.admits(source, sender))
      ) {
        await this.keep(message);
      }
    });
  }

  /** Take a button press. Settles once it counts; a stranger's, or one on a card that is not open there, changes nothing. */
  async press(press: InboundPress): Promise<void> {
    const { source, sender } = press;
    await this.gate.run(source, async () => {
      if (await this.senders.admits(source, sender)) {
        await this.settle(press);
      }
    });
  }

  /**
   * The owner pressed Stop in a conversation: nothing of it runs or waits any
   * more, and their next message goes on with the same chat. Said at once, by
   * whom: how the turn ends is not told on top of it.
   */
  async stop(stop: InboundStop): Promise<void> {
    const { source, sender } = stop;
    await this.gate.run(source, async () => {
      if (await this.senders.admits(source, sender)) {
        const thread = await this.dao.at(source, stop);
        if (thread !== null) {
          await this.stopChat(thread, sender.userId);
        }
      }
    });
  }

  private async stopChat(thread: TriggerThread, by: string): Promise<void> {
    const { id, runId } = thread;
    const run =
      runId === null ? null : await this.runs.getById(runId, this.em.fork());
    // A turn the user began in Geniro is not stopped from here.
    const working =
      run !== null &&
      isWorking(run) &&
      (await this.replies.isAwaited(thread, run.id));
    const trigger = await this.triggers.ofThread(thread);
    // Asked last: Disconnect takes the port first and the conversation some time after it.
    if (this.ports.of(thread.source) === null) {
      return;
    }
    if (trigger === null) {
      void this.replies.say(thread, { kind: 'note', text: SWITCHED_OFF });
      return;
    }
    const dropped = await this.dao.dropWaiting(id);
    for (const { askedIn, text } of dropped) {
      if (askedIn !== null) {
        void this.replies.rewrite(thread, askedIn, notRun(text));
      }
    }
    const starting = (await this.dao.messagesIn('starting', id)).length > 0;
    if (
      thread.stoppedBy === null &&
      (dropped.length > 0 || starting || working)
    ) {
      await this.dao.change(id, { stoppedBy: by });
      void this.replies.say(thread, { kind: 'stopped', by, text: GO_ON });
      if (working) {
        void this.executor.cancel(run.id).catch(this.report('stop a chat'));
      }
    }
    this.presence.refresh(id);
  }

  private async forgetChat(threadId: string, runId: string): Promise<void> {
    const thread = await this.dao.read(threadId);
    if (thread !== null) {
      this.presence.leave(thread, await this.dao.markable(threadId));
    }
    await this.dao.forgetRun(runId);
  }

  /** Whether the message was the code that makes its sender the owner. */
  private async claims(message: InboundMessage): Promise<boolean> {
    const { source, sender } = message;
    const owner = await this.senders.ownerOf(source);
    if (owner?.claimedBy === message.externalId) {
      return true;
    }
    if (
      !message.direct ||
      sender.workspaceId !== this.ports.of(source)?.workspaceId ||
      !(await this.senders.claim(source, sender, message, (heir) =>
        this.forget(source, heir),
      ))
    ) {
      return false;
    }
    void this.replies.say(message, {
      kind: 'note',
      text: 'This is your Geniro now. Only you can start agents and answer them from here.',
    });
    return true;
  }

  private async settle(press: InboundPress): Promise<void> {
    const { action } = press;
    if (action.kind === 'stop') {
      const thread = await this.dao.read(press.cardId);
      if (thread?.source === press.source && thread.placeId === press.placeId) {
        await this.stopChat(thread, press.sender.userId);
      }
      return;
    }
    const card =
      action.kind === 'run' || action.kind === 'skip'
        ? null
        : await this.dao.card(press.cardId);
    const message =
      action.kind === 'run' || action.kind === 'skip'
        ? await this.dao.message(press.cardId)
        : null;
    const threadId = card?.threadId ?? message?.threadId ?? null;
    const thread = threadId === null ? null : await this.dao.read(threadId);
    if (
      thread === null ||
      thread.source !== press.source ||
      thread.placeId !== press.placeId ||
      card?.open === false ||
      card?.answerable === false
    ) {
      return;
    }
    if ((await this.triggers.ofThread(thread)) === null) {
      void this.replies.say(thread, { kind: 'note', text: SWITCHED_OFF });
      return;
    }
    if (card !== null) {
      await this.settleCard(thread, card, press);
      this.attend(thread.id);
    } else if (message !== null) {
      await this.settleStale(thread, message, press);
    }
  }

  /** The chats waiting for main to cut a worktree: the oldest message of each conversation that has none yet and is getting none. */
  async due(now = new Date()): Promise<DueTriggerStart[]> {
    const starts: DueTriggerStart[] = [];
    // A conversation whose start is being made has its chat already.
    const seen = new Set(
      (await this.dao.messagesIn('starting')).map(({ threadId }) => threadId),
    );
    for (const message of await this.dao.messagesIn('queued')) {
      if (seen.has(message.threadId)) {
        continue;
      }
      seen.add(message.threadId);
      const thread = await this.dao.read(message.threadId);
      if (
        thread === null ||
        thread.runId !== null ||
        this.ports.of(thread.source) === null
      ) {
        continue;
      }
      if (isLate(message, now)) {
        await this.askFirst(message);
        continue;
      }
      const place = await this.placeOf(message, thread);
      if (typeof place === 'string') {
        await this.giveUp(message, thread, place, 'queued');
        continue;
      }
      await this.dao.handOut(message.id, {
        projectId: place.project.id,
        folder: place.project.folder,
      });
      starts.push({
        startId: message.id,
        triggerId: place.trigger.id,
        name: triggerTitle(message.text),
        projectId: place.project.id,
        folder: place.project.folder,
        branch: triggerBranchName(thread.source, message.text, message.sentAt),
      });
    }
    return starts;
  }

  /** Start the chat a message asked for, in the worktree main cut for it. */
  async start(
    startId: string,
    { branch, ...settings }: StartTriggerRunInput,
  ): Promise<{ runId: string }> {
    await this.load();
    const asked = await this.requireStart(startId);
    const opened = await this.requireThread(asked);
    const words = await this.wordsFor(opened, asked);
    const kept = randomUUID();
    const { message, thread, trigger } = await this.gate.run(
      opened.source,
      () => this.reserve(startId, kept),
    );
    let runId: string;
    this.making.add(startId);
    this.opening.add(kept);
    try {
      ({ runId } = await this.taskRuns.startProjectRun({
        ...settings,
        runId: kept,
        projectId: trigger.projectId,
        folder: message.folder ?? undefined,
        title: triggerTitle(message.text),
        prompt: words.prompt,
        storedPrompt: message.text,
        target: { teamSlug: trigger.teamSlug },
        location: THIS_MAC_PLACE,
        startedBy: 'user',
        startedFrom: thread.source,
        worktree: branch === null ? undefined : `sched-${startId}`,
      }));
    } catch (error) {
      this.opening.delete(kept);
      await this.giveUp(message, thread, messageOf(error), 'starting');
      throw error;
    } finally {
      this.making.delete(startId);
    }
    const linked = await this.link(thread, runId);
    this.opening.delete(kept);
    if (linked) {
      await this.dao.move(startId, 'starting', 'delivered');
      await this.noteRead(thread, words);
      void this.chats
        .noteInfo(
          runId,
          `Started from ${SOURCE_NAME[thread.source]} · ${trigger.placeName}${broughtAlong(words)}`,
        )
        .catch(this.report('note a start'));
      if ((await this.dao.read(thread.id))?.stoppedBy) {
        await this.executor.cancel(runId);
      }
      this.attend(thread.id);
    }
    return { runId };
  }

  /** Take a conversation's one start: the last look at whether it may still be made. */
  private async reserve(
    startId: string,
    runId: string,
  ): Promise<{
    message: TriggerMessage;
    thread: TriggerThread;
    trigger: MessageTrigger;
  }> {
    const message = await this.requireStart(startId);
    const thread = await this.requireThread(message);
    const place = await this.placeOf(message, thread);
    if (typeof place === 'string') {
      throw new BadRequestException('TRIGGER_CHANGED', place);
    }
    const taken =
      thread.runId !== null ||
      (await this.dao.messagesIn('starting', thread.id)).length > 0;
    if (this.ports.of(thread.source) === null) {
      throw new ConflictException(
        'TRIGGER_SOURCE_AWAY',
        `${SOURCE_NAME[thread.source]} is not connected`,
      );
    }
    if (isLate(message, new Date())) {
      await this.askFirst(message);
      throw new ConflictException(
        'TRIGGER_START_LATE',
        `${startId} waits for its sender's word`,
      );
    }
    if (
      taken ||
      !(await this.dao.move(startId, 'queued', 'starting', { runId }))
    ) {
      throw new ConflictException(
        'TRIGGER_START_TAKEN',
        `${startId} is not waiting to be started`,
      );
    }
    // What was stopped before is dropped already: this start is of a later message.
    await this.dao.change(thread.id, { stoppedBy: null });
    return { message, thread, trigger: place.trigger };
  }

  private async requireThread(message: TriggerMessage): Promise<TriggerThread> {
    const thread = await this.dao.read(message.threadId);
    if (thread === null || message.projectId === null) {
      throw new NotFoundException(
        'TRIGGER_NOT_FOUND',
        'this message was not handed out to be started',
      );
    }
    return thread;
  }

  /** Main could not start it: no worktree, or a refusal that waiting does not change. */
  async startFailed(startId: string, reason: string): Promise<void> {
    const message = await this.requireStart(startId);
    const thread = await this.dao.read(message.threadId);
    if (thread !== null) {
      await this.giveUp(message, thread, reason, 'queued');
    }
  }

  /** Which starts' worktrees main may collect: those no chat stands in and none is on its way to. */
  async finishedStarts(startIds: readonly string[]): Promise<string[]> {
    const root = taskWorktreesRoot();
    const roots = new Set([root, await realpath(root).catch(() => root)]);
    const finished: string[] = [];
    for (const startId of startIds) {
      const state = (await this.dao.message(startId))?.state;
      if (
        this.making.has(startId) ||
        state === 'queued' ||
        state === 'starting' ||
        state === 'stale'
      ) {
        continue;
      }
      const placed = await Promise.all(
        [...roots].map((place) =>
          this.runs.placedUnder(
            scheduleFireFolder(place, startId),
            this.em.fork(),
          ),
        ),
      );
      if (placed.flat().length === 0) {
        finished.push(startId);
      }
    }
    return finished;
  }

  /** The source is gone: its places, its conversations and its owner go, the chats stay. */
  async forgetSource(source: TriggerSource): Promise<void> {
    await this.gate.run(source, async () => {
      await this.senders.forget(source);
      await this.triggers.removeOfSource(source);
      await this.forget(source);
    });
  }

  async appointOwner(
    source: TriggerSource,
    sender: TriggerSender,
  ): Promise<void> {
    await this.gate.run(source, () => this.senders.appoint(source, sender));
  }

  /** Nothing said at the source so far counts any more: another person or another app speaks there now. The chats stay. */
  async forgetConversations(source: TriggerSource): Promise<void> {
    await this.gate.run(source, () => this.forget(source));
  }

  /** `heir` becomes the owner with it or not at all. What stands at the source is told only once it is so. */
  private async forget(
    source: TriggerSource,
    heir: TriggerOwner | null = null,
  ): Promise<void> {
    const left = await Promise.all(
      (await this.dao.linked(source)).map(async (thread) => ({
        thread,
        marked: await this.dao.markable(thread.id),
        cards: await this.dao.openCards(thread.id),
      })),
    );
    await this.dao.forgetSource(source, heir);
    for (const { thread, marked, cards } of left) {
      this.threadOf.delete(thread.runId!);
      this.presence.leave(thread, marked);
      for (const card of cards) {
        this.replies.sayForgotten(thread, card);
      }
    }
  }

  private async keep(message: InboundMessage): Promise<void> {
    const { source, placeId, rootId, direct, addressed, hasFiles } = message;
    const text = message.text.trim();
    const place = direct ? DIRECT_PLACE : placeId;
    const standing = await this.dao.at(source, { placeId, rootId });
    if (standing === null && !addressed) {
      return;
    }
    const say = (words: string): void => {
      void this.replies.say(message, { kind: 'note', text: words });
    };
    const trigger = await (standing === null
      ? this.triggers.startedIn(source, place)
      : this.triggers.ofThread(standing));
    if (!addressed && (trigger === null || text === '')) {
      return;
    }
    if (trigger === null) {
      say(
        standing !== null
          ? SWITCHED_OFF
          : direct
            ? 'Direct messages do not start work yet. Choose a project for them in Geniro.'
            : 'This channel does not start work yet. Add it in Geniro.',
      );
      return;
    }
    if (text === '') {
      say(
        hasFiles
          ? 'Files are not passed on. Write what the agent should do, and add the file in Geniro.'
          : 'Write what the agent should do.',
      );
      return;
    }
    const opened =
      standing === null
        ? Object.assign(new TriggerThread(), {
            triggerId: trigger.id,
            source,
            placeId,
            rootId,
            place,
          })
        : null;
    const thread = standing ?? opened!;
    const question = await this.openQuestion(thread, message.sentAt);
    const late = isLate(
      { sentAt: message.sentAt, approvedAt: null },
      new Date(),
    );
    const kept = Object.assign(new TriggerMessage(), {
      threadId: thread.id,
      externalId: message.externalId,
      messageId: message.messageId,
      text,
      sentAt: message.sentAt,
      cardId: question?.card?.id ?? null,
      state: late ? 'stale' : 'queued',
    } as const);
    if (!(await this.dao.keep(kept, opened))) {
      return;
    }
    if (hasFiles) {
      say('Files are not passed on, the agent gets your words alone.');
    }
    this.presence.refresh(thread.id);
    if (!late && question !== null && question.card === null) {
      say(
        'The agent waits for an answer first: use the buttons, or answer in Geniro. What you wrote goes to it after that.',
      );
    }
    this.attend(thread.id);
  }

  /** The question a chat waits on, with its card when words written at `sentAt` can be the answer to it. */
  private async openQuestion(
    { id, runId }: TriggerThread,
    sentAt: Date,
  ): Promise<{ card: TriggerCard | null } | null> {
    const asked =
      runId === null
        ? []
        : this.approvals.listByRun(runId).filter(({ question }) => question);
    if (runId === null || asked.length === 0) {
      return null;
    }
    const card =
      (await this.dao.openCards(id)).find(
        ({ requestId, answerable, writtenAt }) =>
          answerable &&
          writtenAt !== null &&
          sentAt > writtenAt &&
          requestId === asked[0]!.requestId,
      ) ?? null;
    const questions =
      card === null
        ? []
        : await this.replies.questionsOf(runId, card.requestId);
    return {
      card: asked.length === 1 && questions.length === 1 ? card : null,
    };
  }

  private async giveUp(
    message: TriggerMessage,
    thread: TriggerThread,
    reason: string,
    from: 'queued' | 'starting',
  ): Promise<void> {
    if (await this.dao.move(message.id, from, 'failed', { reason })) {
      void this.replies.say(thread, {
        kind: 'note',
        text: `Could not start: ${reason}\nPut it right in Geniro, then write here again.`,
      });
      this.presence.refresh(thread.id);
    }
  }

  /** A late message waits for its sender's word: they are asked anew each time it grew old. */
  private async askFirst(message: TriggerMessage): Promise<void> {
    if (await this.dao.move(message.id, 'queued', 'stale', { asked: false })) {
      this.attend(message.threadId);
    }
  }

  /** Ask about each late message its sender was not asked about yet. */
  private async askAboutLate(threadId: string): Promise<void> {
    for (const { id, text, asked } of await this.dao.messagesIn(
      'stale',
      threadId,
    )) {
      const written = asked
        ? null
        : await this.replies.tell(threadId, {
            kind: 'stale',
            cardId: id,
            text,
          });
      if (
        written !== null &&
        !(await this.dao.markAsked(id, written.messageId))
      ) {
        // Stopped while it was being asked about.
        const thread = await this.dao.read(threadId);
        if (thread !== null) {
          void this.replies.rewrite(thread, written.messageId, notRun(text));
        }
      }
    }
  }

  private async settleStale(
    thread: TriggerThread,
    message: TriggerMessage,
    { action, messageId }: InboundPress,
  ): Promise<void> {
    const run = action.kind === 'run';
    if (
      !(await this.dao.move(message.id, 'stale', run ? 'queued' : 'skipped', {
        ...(run ? { approvedAt: new Date() } : {}),
      }))
    ) {
      return;
    }
    void this.replies.rewrite(thread, messageId, {
      kind: 'note',
      text: !run
        ? 'Skipped.'
        : `Running it now: “${message.text.slice(0, QUOTE_CHARS)}”`,
    });
    this.attend(thread.id);
  }

  /** The answer goes first and the card is closed after it: were Geniro to stop between the two, the question could still be answered. */
  private async settleCard(
    thread: TriggerThread,
    card: TriggerCard,
    { action, messageId }: InboundPress,
  ): Promise<void> {
    let answer: string | null = null;
    let outcome = action.kind === 'allow' ? 'Allowed.' : 'Denied.';
    if (action.kind === 'answer') {
      const questions = await this.replies.questionsOf(
        card.runId,
        card.requestId,
      );
      const values = questions.map(({ options, multiSelect }, index) => {
        const picks = action.picks[index] ?? [];
        return (multiSelect ? picks : picks.slice(0, 1))
          .flatMap((pick) => options[pick]?.label ?? [])
          .join(', ');
      });
      if (values.length === 0 || values.includes('')) {
        void this.replies.say(thread, {
          kind: 'note',
          text: 'Answer every question first.',
        });
        return;
      }
      answer = combinedAnswer(values, questions);
      outcome = `Answered: ${values.join(' · ')}`;
    }
    if (this.ports.of(thread.source) === null) {
      return;
    }
    let counted = true;
    try {
      if (answer !== null) {
        this.give(card, answer);
      } else {
        const allow = action.kind === 'allow';
        this.answers.verdict(card.runId, card.requestId, { allow }, 'remote');
        void this.chats
          .noteInfo(
            card.runId,
            `${allow ? 'Allowed' : 'Denied'} from ${SOURCE_NAME[thread.source]}`,
          )
          .catch(this.report('note a permission'));
      }
    } catch (error) {
      if (!(error instanceof ConflictException)) {
        throw error;
      }
      counted = false;
      outcome = NO_LONGER_NEEDED;
    }
    await this.dao.closeCard(card.id, counted);
    this.replies.sayClosed(thread, card, outcome, messageId);
  }

  private give(
    card: Pick<TriggerCard, 'runId' | 'requestId'>,
    text: string,
  ): void {
    this.answers.answer(
      card.runId,
      card.requestId,
      { text, images: [] },
      'remote',
    );
  }

  /** Tell what a conversation has to be told, then hand its chat what was written to it meanwhile; neither waits for the other to work. */
  private attend(threadId: string): void {
    void this.work
      .run(threadId, async () => {
        await this.askAboutLate(threadId).catch(this.tryAgain(threadId));
        await this.replies
          .bringUpToDate(threadId)
          .catch(this.tryAgain(threadId));
        this.presence.refresh(threadId);
        await this.handOver(threadId);
        this.presence.refresh(threadId);
      })
      .catch(this.tryAgain(threadId));
  }

  private tryAgain(threadId: string): (error: unknown) => void {
    return (error) => {
      if (error instanceof TriggerPostError && error.passing) {
        this.attendLater(threadId, error.retryAfterMs ?? AGAIN_MS);
        return;
      }
      this.report('attend to a conversation')(error);
    };
  }

  private attendLater(threadId: string, waitMs = AGAIN_MS): void {
    clearTimeout(this.again.get(threadId));
    const timer = setTimeout(() => {
      this.again.delete(threadId);
      this.attend(threadId);
    }, waitMs);
    timer.unref();
    this.again.set(threadId, timer);
  }

  private async handOver(threadId: string): Promise<void> {
    for (const { id } of await this.dao.messagesIn('queued', threadId)) {
      if (!(await this.passOn(threadId, id))) {
        return;
      }
    }
  }

  /** Deal with one waiting message; false when it, and so every later one, has to wait. */
  private async passOn(threadId: string, messageId: string): Promise<boolean> {
    const thread = await this.dao.read(threadId);
    if (thread === null || thread.runId === null) {
      return false;
    }
    let reason: string;
    try {
      const look = () =>
        this.gate.run(thread.source, () => this.nextFor(thread, messageId));
      const seen = await look();
      if (typeof seen === 'string') {
        return seen === 'done';
      }
      const words = await this.wordsFor(thread, seen.message);
      // Reading the thread takes a while, and the owner may have disconnected or stopped it meanwhile.
      const next = await look();
      if (typeof next === 'string') {
        return next === 'done';
      }
      await this.dao.change(threadId, { stoppedBy: null });
      await this.write(next.run, next.message, words.prompt, next.ownTurn);
      await this.dao.move(messageId, 'queued', 'delivered');
      await this.noteRead(thread, words);
      if (words.remarks > 0) {
        void this.chats
          .noteInfo(next.run.id, `Sent${broughtAlong(words)}`)
          .catch(this.report('note what was read'));
      }
      return true;
    } catch (error) {
      if (error instanceof ConflictException && WAITS.has(error.errorCode)) {
        this.attendLater(threadId);
        return false;
      }
      reason = messageOf(error);
    }
    if (await this.dao.move(messageId, 'queued', 'failed', { reason })) {
      void this.replies.say(thread, {
        kind: 'note',
        text: `Not sent to the agent: ${reason}`,
      });
    }
    return true;
  }

  /** What becomes of a waiting message, by a last look at whether it may still go. */
  private async nextFor(
    { id: threadId, source }: TriggerThread,
    messageId: string,
  ): Promise<
    'wait' | 'done' | { run: Run; message: TriggerMessage; ownTurn: boolean }
  > {
    const thread = await this.dao.read(threadId);
    const message = await this.dao.message(messageId);
    if (thread === null || message?.state !== 'queued') {
      return 'wait';
    }
    const run = await this.requireRun(thread);
    const answered = await this.answered(thread, message);
    if (answered !== 'no') {
      return answered;
    }
    if (this.approvals.awaitingFor(run.id) === 'question') {
      return 'wait';
    }
    const late = isLate(message, new Date());
    const working = isWorking(run);
    if (working && (late || (await this.replies.isElsewhere(thread, run.id)))) {
      return 'wait';
    }
    if (this.ports.of(source) === null) {
      return 'wait';
    }
    if (late) {
      await this.askFirst(message);
      return 'done';
    }
    return { run, message, ownTurn: !working };
  }

  /** The chat a message may still go to: its place is on, and it works where it was started. */
  private async requireRun(thread: TriggerThread): Promise<Run> {
    if ((await this.triggers.ofThread(thread)) === null) {
      throw new Error('what started this chat was switched off in Geniro');
    }
    const run = await this.runs.getById(thread.runId!, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', 'the chat was deleted');
    }
    if (run.cwd !== thread.cwd || (run.cwd !== null && isFolderGone(run.cwd))) {
      throw new Error(
        'this chat no longer has the folder it worked in. Go on with it in Geniro',
      );
    }
    return run;
  }

  /** Give a reply to the question it was written under; one closed meanwhile leaves it an ordinary message. */
  private async answered(
    thread: TriggerThread,
    message: TriggerMessage,
  ): Promise<'done' | 'wait' | 'no'> {
    const card =
      message.cardId === null ? null : await this.dao.card(message.cardId);
    if (card === null) {
      return 'no';
    }
    // The agent has these words. Whether they came from here is not known.
    if (await this.replies.wasAnsweredWith(card, message.text)) {
      await this.dao.move(message.id, 'queued', 'delivered');
      return 'done';
    }
    if (!card.open || isLate(message, new Date())) {
      return 'no';
    }
    if (this.ports.of(thread.source) === null) {
      return 'wait';
    }
    try {
      this.give(card, message.text);
    } catch (error) {
      if (!(error instanceof ConflictException)) {
        throw error;
      }
      await this.dao.closeCard(card.id, false);
      this.replies.sayClosed(thread, card, NO_LONGER_NEEDED);
      return 'no';
    }
    await this.dao.settleAnswer(card.id, message.id);
    this.replies.sayClosed(thread, card, 'Answered.');
    return 'done';
  }

  /** A message as the agent gets it: with what stands in the thread beside it since the agent last read there. */
  private async wordsFor(
    thread: TriggerThread,
    message: TriggerMessage,
  ): Promise<AgentWords> {
    const { source } = thread;
    const context = await this.contextOf(thread, message);
    return {
      prompt: triggerPrompt(message.text, {
        source: SOURCE_NAME[source],
        ownerId: (await this.senders.ownerOf(source))?.userId ?? 'unknown',
        context,
        asked: await this.replies.askedOfThisTurn(thread),
      }),
      readTo: context === null ? null : message.messageId,
      remarks: context?.length ?? 0,
    };
  }

  /** The thread's other messages before this one; in the owner's direct messages there are none. */
  private async contextOf(
    thread: TriggerThread,
    { messageId }: TriggerMessage,
  ): Promise<ThreadContext> {
    const port = this.ports.of(thread.source);
    if (thread.place === DIRECT_PLACE || port === null) {
      return [];
    }
    try {
      const [remarks, { messages }] = await Promise.all([
        port.remarks(thread, { after: thread.readTo, before: messageId }),
        this.dao.saidHere(thread.id),
      ]);
      const kept = new Set(messages.map((message) => message.messageId));
      return remarks.filter((remark) => !kept.has(remark.messageId));
    } catch (error) {
      this.report('read a thread')(error);
      return null;
    }
  }

  private async noteRead(
    { id }: TriggerThread,
    { readTo }: AgentWords,
  ): Promise<void> {
    if (readTo !== null) {
      await this.dao.change(id, { readTo });
    }
  }

  /** `ownTurn`: a turn of its own or none, so it never joins one the user began in Geniro meanwhile. */
  private async write(
    run: Run,
    message: TriggerMessage,
    prompt: string,
    ownTurn: boolean,
  ): Promise<void> {
    await this.executor.sendMessage(
      run.id,
      prompt,
      [],
      message.id,
      undefined,
      message.text,
      undefined,
      undefined,
      true,
      undefined,
      true,
      ownTurn,
    );
  }

  /** False when the conversation was forgotten while its chat was made: the chat stays, and is told nowhere. */
  private async link(thread: TriggerThread, runId: string): Promise<boolean> {
    const run = await this.runs.getById(runId, this.em.fork());
    const linked = await this.dao.change(thread.id, {
      runId,
      cwd: run?.cwd ?? null,
    });
    if (linked) {
      this.threadOf.set(runId, thread.id);
    }
    return linked;
  }

  private load(): Promise<void> {
    this.loaded ??= (async () => {
      for (const { id, runId } of await this.dao.linked()) {
        this.threadOf.set(runId!, id);
      }
      for (const message of await this.dao.messagesIn('starting')) {
        await this.recover(message);
      }
    })();
    return this.loaded;
  }

  /** Geniro stopped while it started this one: go on with the chat when it was made, ask when it was not. */
  private async recover(message: TriggerMessage): Promise<void> {
    const thread = await this.dao.read(message.threadId);
    const run =
      message.runId === null
        ? null
        : await this.runs.getById(message.runId, this.em.fork());
    if (thread === null || run === null) {
      await this.dao.move(message.id, 'starting', 'stale', { asked: false });
      return;
    }
    await this.link(thread, run.id);
    // A team without its first words never began: it is given them, so where it stopped is not told.
    const begun = (await this.items.firstUserMessage(run.id)) !== null;
    if (!begun) {
      await this.dao.change(thread.id, {
        repliedSeq: await this.items.maxSeq(run.id, this.em.fork()),
      });
    }
    await this.dao.move(message.id, 'starting', begun ? 'delivered' : 'queued');
  }

  /** A source is back: bring every conversation up to date, and ask about each late message nobody was asked about. */
  private async catchUp(): Promise<void> {
    await this.load();
    const late = await this.dao.messagesIn('stale');
    for (const threadId of new Set([
      ...late.filter(({ asked }) => !asked).map((message) => message.threadId),
      ...this.threadOf.values(),
    ])) {
      this.attend(threadId);
    }
  }

  /** Where a message starts, or why it cannot: a place pointed elsewhere since the hand-out has a worktree of the wrong project. */
  private async placeOf(
    message: TriggerMessage,
    thread: TriggerThread,
  ): Promise<{ trigger: MessageTrigger; project: Project } | string> {
    const trigger = await this.triggers.ofThread(thread);
    const project =
      trigger === null
        ? null
        : await this.projects.getById(trigger.projectId, this.em.fork());
    if (trigger === null || project === null) {
      return 'this place no longer starts work in Geniro';
    }
    return message.projectId === null ||
      (message.projectId === project.id && message.folder === project.folder)
      ? { trigger, project }
      : 'its project was changed in Geniro meanwhile. Write it again';
  }

  private async requireStart(startId: string): Promise<TriggerMessage> {
    const message = await this.dao.message(startId);
    if (message === null) {
      throw new NotFoundException(
        'TRIGGER_START_NOT_FOUND',
        `no start ${startId}`,
      );
    }
    return message;
  }

  private report(what: string): (error: unknown) => void {
    return (error) => {
      this.logger.warn(`could not ${what}: ${messageOf(error)}`);
    };
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Whether a message waited too long since it was written, or since its sender said to run it. */
function isLate(
  { sentAt, approvedAt }: Pick<TriggerMessage, 'sentAt' | 'approvedAt'>,
  now: Date,
): boolean {
  return (
    now.getTime() - Math.max(sentAt.getTime(), approvedAt?.getTime() ?? 0) >
    TRIGGER_STALE_MS
  );
}
