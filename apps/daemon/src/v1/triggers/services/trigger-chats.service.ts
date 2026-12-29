import { realpath } from 'node:fs/promises';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';
import type { Subscription } from 'rxjs';

import type { RunItemEvent } from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { combinedAnswer } from '../../agents/utils/card-questions';
import { asArray, asRecord } from '../../agents/utils/json-util';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { ProjectDao } from '../../projects/dao/project.dao';
import { isTerminalRunStatus } from '../../runs/runs.types';
import { TaskRunsService } from '../../tasks/services/task-runs.service';
import {
  scheduleFireFolder,
  taskWorktreesRoot,
} from '../../tasks/utils/task-worktree';
import { AnswerImagesService } from '../../teams/services/answer-images.service';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import { MessageTriggerDao } from '../dao/message-trigger.dao';
import { TriggerThreadDao } from '../dao/trigger-thread.dao';
import type { StartTriggerRunInput } from '../dto/triggers.dto';
import type { MessageTrigger } from '../entity/message-trigger.entity';
import type { TriggerCard } from '../entity/trigger-card.entity';
import { TriggerMessage } from '../entity/trigger-message.entity';
import { TriggerThread } from '../entity/trigger-thread.entity';
import {
  DIRECT_PLACE,
  type DueTriggerStart,
  type InboundMessage,
  type InboundPress,
  TRIGGER_STALE_MS,
  TriggerPostError,
  type TriggerSource,
} from '../triggers.types';
import { triggerBranchName, triggerTitle } from '../utils/trigger-start';
import { TriggerPorts } from './trigger-ports.registry';
import { TriggerRepliesService } from './trigger-replies.service';
import { TriggerSendersService } from './trigger-senders.service';
import { TriggersService, triggerTargetOf } from './triggers.service';

/** The wait before a chat that took no message, or a source that took no reply, is asked again. */
const AGAIN_MS = 5_000;

/** Refusals that end by themselves: the message waits. */
const WAITS: ReadonlySet<string> = new Set([
  'RUN_BUSY',
  'RUN_AWAITS_ANSWER',
  'RUN_AWAITS_SIGN_IN',
]);

const SOURCE_NAME: Record<TriggerSource, string> = { slack: 'Slack' };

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
  private readonly arrivals = new KeyedChain();
  private readonly work = new KeyedChain();
  /** The conversation of each chat started from one. */
  private readonly threadOf = new Map<string, string>();
  /** Chats a message of this service is on its way into. */
  private readonly writing = new Set<string>();
  private readonly again = new Map<string, NodeJS.Timeout>();
  private readonly subscriptions: Subscription[] = [];
  private loaded: Promise<void> | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly dao: TriggerThreadDao,
    private readonly triggerDao: MessageTriggerDao,
    private readonly triggers: TriggersService,
    private readonly senders: TriggerSendersService,
    private readonly ports: TriggerPorts,
    private readonly replies: TriggerRepliesService,
    private readonly projects: ProjectDao,
    private readonly runs: RunDao,
    private readonly taskRuns: TaskRunsService,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly answers: AnswerImagesService,
    private readonly approvals: ApprovalRegistry,
    private readonly bus: AgentEventBus,
  ) {}

  onModuleInit(): void {
    this.subscriptions.push(
      this.bus.allStatuses().subscribe(({ runId, status, awaiting }) => {
        const threadId = this.threadOf.get(runId);
        if (
          threadId !== undefined &&
          (awaiting !== undefined ||
            (status !== null &&
              status !== undefined &&
              isTerminalRunStatus(status)))
        ) {
          this.attend(threadId);
        }
      }),
      this.bus.all().subscribe((event) => this.noticeUser(event)),
      this.bus.allDeleted().subscribe((runId) => {
        if (this.threadOf.delete(runId)) {
          void this.dao.forgetRun(runId).catch(this.report('forget a chat'));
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
    if (!(await this.senders.admits(message.source, message.sender))) {
      return;
    }
    const { source, placeId, rootId } = message;
    await this.arrivals.run(`${source}:${placeId}:${rootId}`, () =>
      this.keep(message),
    );
  }

  /** Take a button press. A stranger's, or one on a card that is not open there, changes nothing. */
  async press(press: InboundPress): Promise<void> {
    if (!(await this.senders.admits(press.source, press.sender))) {
      return;
    }
    if (press.action.kind === 'run' || press.action.kind === 'skip') {
      await this.settleStale(press, press.action.kind === 'run');
      return;
    }
    const card = await this.dao.card(press.cardId);
    const thread = card === null ? null : await this.dao.read(card.threadId);
    if (
      card === null ||
      thread === null ||
      !card.open ||
      !card.answerable ||
      thread.source !== press.source ||
      thread.placeId !== press.placeId ||
      card.messageId !== press.messageId
    ) {
      return;
    }
    await this.work.run(thread.id, () => this.settleCard(thread, card, press));
    this.attend(thread.id);
  }

  /** The chats waiting for main to cut a worktree: the oldest message of each conversation that has none yet. */
  async due(now = new Date()): Promise<DueTriggerStart[]> {
    const starts: DueTriggerStart[] = [];
    const seen = new Set<string>();
    for (const message of await this.dao.messagesIn('queued')) {
      if (seen.has(message.threadId)) {
        continue;
      }
      seen.add(message.threadId);
      const thread = await this.dao.read(message.threadId);
      if (thread === null || thread.runId !== null) {
        continue;
      }
      if (now.getTime() - message.updatedAt.getTime() > TRIGGER_STALE_MS) {
        if (await this.dao.move(message.id, 'queued', 'stale')) {
          void this.askWhetherToRun(message, thread);
        }
        continue;
      }
      const trigger = await this.triggerOf(thread);
      const project =
        trigger === null
          ? null
          : await this.projects.getById(trigger.projectId, this.em.fork());
      if (trigger === null || project === null) {
        await this.giveUp(
          message,
          thread,
          'this place no longer starts work in Geniro',
          'queued',
        );
        continue;
      }
      starts.push({
        startId: message.id,
        triggerId: trigger.id,
        name: triggerTitle(message.text),
        folder: project.folder,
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
    const message = await this.requireStart(startId);
    const thread = await this.dao.read(message.threadId);
    const trigger = thread === null ? null : await this.triggerOf(thread);
    if (thread === null || trigger === null) {
      throw new NotFoundException(
        'TRIGGER_NOT_FOUND',
        'the place this message came from no longer starts work',
      );
    }
    if (!(await this.dao.move(startId, 'queued', 'starting'))) {
      throw new ConflictException(
        'TRIGGER_START_TAKEN',
        `${startId} is not waiting to be started`,
      );
    }
    let runId: string;
    try {
      const target = triggerTargetOf(trigger);
      ({ runId } = await this.taskRuns.startProjectRun({
        ...settings,
        projectId: trigger.projectId,
        title: triggerTitle(message.text),
        prompt: message.text,
        target: {
          ...target,
          modelParameters: JSON.stringify(target.modelParameters),
        },
        startedBy: 'user',
        worktree: branch === null ? undefined : `sched-${startId}`,
      }));
    } catch (error) {
      await this.giveUp(message, thread, messageOf(error), 'starting');
      throw error;
    }
    await this.dao.change(thread.id, { runId, following: true });
    await this.dao.move(startId, 'starting', 'delivered');
    this.threadOf.set(runId, thread.id);
    void this.noteStart(runId, thread, trigger);
    this.attend(thread.id);
    return { runId };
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
      if (state === 'queued' || state === 'starting' || state === 'stale') {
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
    for (const thread of await this.dao.linked()) {
      if (thread.source === source && thread.runId !== null) {
        this.threadOf.delete(thread.runId);
      }
    }
    await this.senders.forget(source);
    await this.triggers.removeOfSource(source);
    await this.dao.forgetSource(source);
  }

  private async keep(message: InboundMessage): Promise<void> {
    const { source, placeId, rootId, direct } = message;
    const text = message.text.trim();
    if (text === '') {
      void this.replies.say(message, {
        kind: 'note',
        text: 'Write what the agent should do.',
      });
      return;
    }
    const standing = await this.dao.at(source, { placeId, rootId });
    const running = (standing?.runId ?? null) !== null;
    const trigger = running
      ? null
      : await this.triggers.startedIn(source, direct ? DIRECT_PLACE : placeId);
    if (!running && trigger === null) {
      void this.replies.say(message, {
        kind: 'note',
        text: direct
          ? 'Direct messages do not start work yet. Choose a project for them in Geniro.'
          : 'This channel does not start work yet. Add it in Geniro.',
      });
      return;
    }
    const opened =
      standing === null
        ? Object.assign(new TriggerThread(), {
            source,
            placeId,
            rootId,
            triggerId: trigger!.id,
          })
        : null;
    const thread = standing ?? opened!;
    const stale = Date.now() - message.sentAt.getTime() > TRIGGER_STALE_MS;
    const kept = Object.assign(new TriggerMessage(), {
      threadId: thread.id,
      externalId: message.externalId,
      text,
      sentAt: message.sentAt,
      state: stale ? 'stale' : 'queued',
    } as const);
    if (!(await this.dao.keep(kept, opened))) {
      return;
    }
    if (message.hasFiles) {
      void this.replies.say(message, {
        kind: 'note',
        text: 'Files are not passed on, the agent gets your words alone.',
      });
    }
    if (stale) {
      void this.askWhetherToRun(kept, thread);
    } else if (thread.runId === null) {
      void this.acknowledge(thread);
    } else {
      this.attend(thread.id);
    }
  }

  private async acknowledge(thread: TriggerThread): Promise<void> {
    const statusMessageId = await this.replies.say(thread, {
      kind: 'note',
      text: 'Got it, starting.',
    });
    if (statusMessageId !== null) {
      await this.dao.change(thread.id, { statusMessageId });
    }
  }

  private async noteStart(
    runId: string,
    thread: TriggerThread,
    trigger: MessageTrigger,
  ): Promise<void> {
    try {
      await this.chats.noteInfo(
        runId,
        `Started from ${SOURCE_NAME[thread.source]} · ${trigger.placeName}`,
      );
      const project = await this.projects.getById(
        trigger.projectId,
        this.em.fork(),
      );
      await this.tellStatus(
        thread,
        `Working on it in ${project?.name ?? 'Geniro'}.`,
      );
    } catch (error) {
      this.report('note a start')(error);
    }
  }

  /** Rewrite the conversation's own status line, or write one when it has none. */
  private async tellStatus(thread: TriggerThread, text: string): Promise<void> {
    const statusMessageId =
      (await this.dao.read(thread.id))?.statusMessageId ?? null;
    if (statusMessageId === null) {
      await this.replies.say(thread, { kind: 'note', text });
    } else {
      await this.replies.rewrite(thread, statusMessageId, {
        kind: 'note',
        text,
      });
    }
  }

  private async giveUp(
    message: TriggerMessage,
    thread: TriggerThread,
    reason: string,
    from: 'queued' | 'starting',
  ): Promise<void> {
    if (await this.dao.move(message.id, from, 'failed', reason)) {
      void this.tellStatus(thread, `Could not start: ${reason}`).catch(
        this.report('tell a failed start'),
      );
    }
  }

  private async askWhetherToRun(
    message: TriggerMessage,
    thread: TriggerThread,
  ): Promise<void> {
    const asked = await this.replies.say(thread, {
      kind: 'stale',
      cardId: message.id,
      text: message.text,
    });
    if (asked !== null) {
      await this.dao.markAsked(message.id);
    }
  }

  private async settleStale(press: InboundPress, run: boolean): Promise<void> {
    const message = await this.dao.message(press.cardId);
    const thread =
      message === null ? null : await this.dao.read(message.threadId);
    if (
      message === null ||
      thread === null ||
      thread.source !== press.source ||
      thread.placeId !== press.placeId ||
      !(await this.dao.move(message.id, 'stale', run ? 'queued' : 'skipped'))
    ) {
      return;
    }
    await this.replies.rewrite(thread, press.messageId, {
      kind: 'note',
      text: run ? 'Got it, starting.' : 'Skipped.',
    });
    if (run && thread.runId === null) {
      await this.dao.change(thread.id, { statusMessageId: press.messageId });
    } else if (run) {
      this.attend(thread.id);
    }
  }

  private async settleCard(
    thread: TriggerThread,
    card: TriggerCard,
    { action }: InboundPress,
  ): Promise<void> {
    try {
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
        this.give(card, combinedAnswer(values, questions));
        await this.dao.change(thread.id, { following: true });
        await this.replies.closeCard(
          thread,
          card,
          `Answered: ${values.join(' · ')}`,
        );
        return;
      }
      const allow = action.kind === 'allow';
      this.answers.verdict(card.runId, card.requestId, { allow }, 'remote');
      await this.dao.change(thread.id, { following: true });
      await this.replies.closeCard(
        thread,
        card,
        allow ? 'Allowed.' : 'Denied.',
      );
      await this.chats.noteInfo(
        card.runId,
        `${allow ? 'Allowed' : 'Denied'} from ${SOURCE_NAME[thread.source]}`,
      );
    } catch (error) {
      if (!(error instanceof ConflictException)) {
        throw error;
      }
      await this.replies.closeCard(
        thread,
        card,
        'Answered in Geniro, or no longer needed.',
      );
    }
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

  /** Tell what the chat has to say, then hand it what was written to it meanwhile. */
  private attend(threadId: string): void {
    void this.work
      .run(threadId, async () => {
        await this.replies.bringUpToDate(threadId);
        await this.handOver(threadId);
      })
      .catch((error: unknown) => {
        if (error instanceof TriggerPostError && error.passing) {
          this.attendLater(threadId);
          return;
        }
        this.report('attend to a conversation')(error);
      });
  }

  private attendLater(threadId: string): void {
    clearTimeout(this.again.get(threadId));
    const timer = setTimeout(() => {
      this.again.delete(threadId);
      this.attend(threadId);
    }, AGAIN_MS);
    timer.unref();
    this.again.set(threadId, timer);
  }

  private async handOver(threadId: string): Promise<void> {
    for (const message of await this.dao.messagesIn('queued', threadId)) {
      const thread = await this.dao.read(threadId);
      if (thread === null || thread.runId === null) {
        return;
      }
      try {
        if (!(await this.answeredWith(thread, thread.runId, message.text))) {
          await this.write(thread.runId, message);
        }
      } catch (error) {
        if (error instanceof ConflictException && WAITS.has(error.errorCode)) {
          this.attendLater(threadId);
          return;
        }
        await this.dao.move(message.id, 'queued', 'failed', messageOf(error));
        void this.replies.say(thread, {
          kind: 'note',
          text: `Not sent to the agent: ${messageOf(error)}`,
        });
        continue;
      }
      await this.dao.move(message.id, 'queued', 'delivered');
      await this.dao.change(threadId, { following: true });
    }
  }

  /** Whether the message was the answer to the one question the chat waits on; throws where it can be neither an answer nor a message. */
  private async answeredWith(
    thread: TriggerThread,
    runId: string,
    text: string,
  ): Promise<boolean> {
    const asked = this.approvals
      .listByRun(runId)
      .filter(({ question }) => question);
    if (asked.length === 0) {
      return false;
    }
    const card = (await this.dao.openCards(thread.id)).find(
      ({ requestId, answerable }) =>
        answerable && requestId === asked[0]!.requestId,
    );
    const questions =
      card === undefined
        ? []
        : await this.replies.questionsOf(runId, card.requestId);
    if (asked.length > 1 || card === undefined || questions.length !== 1) {
      throw new Error(
        card === undefined
          ? 'the agent waits for an answer in Geniro'
          : 'the agent asks several things, answer them with the buttons',
      );
    }
    this.give(card, text);
    await this.replies.closeCard(thread, card, 'Answered.');
    return true;
  }

  private async write(runId: string, message: TriggerMessage): Promise<void> {
    const run = await this.runs.getById(runId, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', 'the chat was deleted');
    }
    this.writing.add(runId);
    try {
      await (run.teamId === null
        ? this.chats.sendMessage(runId, message.text, [], {
            clientMessageId: message.id,
            byPerson: true,
          })
        : this.executor.sendMessage(
            runId,
            message.text,
            [],
            message.id,
            undefined,
            undefined,
            undefined,
            undefined,
            false,
            undefined,
            true,
          ));
    } finally {
      this.writing.delete(runId);
    }
  }

  /** The user went on with the chat in Geniro: from here on it is told there alone. */
  private noticeUser({ runId, item }: RunItemEvent): void {
    const threadId = this.threadOf.get(runId);
    if (
      threadId !== undefined &&
      item.kind === 'message' &&
      item.role === 'user' &&
      item.memberId === null &&
      !this.writing.has(runId) &&
      asArray(asRecord(item.payload)?.cardIds).length === 0
    ) {
      void this.dao
        .change(threadId, { following: false })
        .catch(this.report('leave a conversation'));
    }
  }

  private load(): Promise<void> {
    this.loaded ??= (async () => {
      for (const { id, runId } of await this.dao.linked()) {
        this.threadOf.set(runId!, id);
      }
      for (const message of await this.dao.messagesIn('starting')) {
        const thread = await this.dao.read(message.threadId);
        await (thread === null || thread.runId === null
          ? this.dao.move(message.id, 'starting', 'stale')
          : this.dao.move(message.id, 'starting', 'delivered'));
      }
    })();
    return this.loaded;
  }

  /** A source is back: ask about each old message nobody was asked about, and bring every conversation up to date. */
  private async catchUp(): Promise<void> {
    await this.load();
    for (const message of await this.dao.messagesIn('stale')) {
      const thread = message.asked
        ? null
        : await this.dao.read(message.threadId);
      if (thread !== null) {
        await this.askWhetherToRun(message, thread);
      }
    }
    for (const threadId of this.threadOf.values()) {
      this.attend(threadId);
    }
  }

  private async triggerOf(
    thread: TriggerThread,
  ): Promise<MessageTrigger | null> {
    const trigger = await this.triggerDao.load(
      thread.triggerId,
      this.em.fork(),
    );
    return trigger?.enabled === true ? trigger : null;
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
