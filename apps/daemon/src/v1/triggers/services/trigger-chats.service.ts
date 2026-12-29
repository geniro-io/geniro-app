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

import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { combinedAnswer } from '../../agents/utils/card-questions';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { isFolderGone } from '../../agents/utils/turn-folder';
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
import {
  NO_LONGER_NEEDED,
  TriggerRepliesService,
} from './trigger-replies.service';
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

const SWITCHED_OFF =
  'This place is switched off in Geniro, so nothing from here reaches the agent. Go on with the chat in Geniro.';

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
  private readonly again = new Map<string, NodeJS.Timeout>();
  private readonly subscriptions: Subscription[] = [];
  private loaded: Promise<void> | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly dao: TriggerThreadDao,
    private readonly triggers: TriggersService,
    private readonly senders: TriggerSendersService,
    private readonly ports: TriggerPorts,
    private readonly replies: TriggerRepliesService,
    private readonly projects: ProjectDao,
    private readonly runs: RunDao,
    private readonly items: ItemDao,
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

  /** Take a button press. Settles once it counts; a stranger's, or one on a card that is not open there, changes nothing. */
  async press(press: InboundPress): Promise<void> {
    if (!(await this.senders.admits(press.source, press.sender))) {
      return;
    }
    const { action } = press;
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
      if (
        thread === null ||
        thread.runId !== null ||
        this.ports.of(thread.source) === null
      ) {
        continue;
      }
      if (isLate(message, now)) {
        await this.askFirst(message, thread);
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
    const message = await this.requireStart(startId);
    const thread = await this.dao.read(message.threadId);
    if (thread === null || message.projectId === null) {
      throw new NotFoundException(
        'TRIGGER_NOT_FOUND',
        'this message was not handed out to be started',
      );
    }
    if (this.ports.of(thread.source) === null) {
      throw new ConflictException(
        'TRIGGER_SOURCE_AWAY',
        `${SOURCE_NAME[thread.source]} is not connected`,
      );
    }
    const place = await this.placeOf(message, thread);
    if (typeof place === 'string') {
      throw new BadRequestException('TRIGGER_CHANGED', place);
    }
    if (isLate(message, new Date())) {
      await this.askFirst(message, thread);
      throw new ConflictException(
        'TRIGGER_START_LATE',
        `${startId} waits for its sender's word`,
      );
    }
    const { trigger } = place;
    const kept = randomUUID();
    if (
      !(await this.dao.move(startId, 'queued', 'starting', { runId: kept }))
    ) {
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
        runId: kept,
        clientMessageId: startId,
        projectId: trigger.projectId,
        folder: message.folder ?? undefined,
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
    await this.link(thread, runId);
    await this.dao.move(startId, 'starting', 'delivered');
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
    await this.senders.forget(source);
    await this.triggers.removeOfSource(source);
    await this.forgetConversations(source);
  }

  /** Nothing said at the source so far counts any more: another person or another app speaks there now. The chats stay. */
  async forgetConversations(source: TriggerSource): Promise<void> {
    for (const thread of await this.dao.linked(source)) {
      this.threadOf.delete(thread.runId!);
      for (const card of await this.dao.openCards(thread.id)) {
        this.replies.sayClosed(thread, card, 'Answer this one in Geniro.');
      }
    }
    await this.dao.forgetSource(source);
  }

  private async keep(message: InboundMessage): Promise<void> {
    const { source, placeId, rootId, direct, hasFiles } = message;
    const text = message.text.trim();
    const place = direct ? DIRECT_PLACE : placeId;
    const standing = await this.dao.at(source, { placeId, rootId });
    const say = (words: string): void => {
      void this.replies.say(message, { kind: 'note', text: words });
    };
    if ((await this.triggers.startedIn(source, place)) === null) {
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
        ? Object.assign(new TriggerThread(), { source, placeId, rootId, place })
        : null;
    const thread = standing ?? opened!;
    const question = await this.openQuestion(thread);
    const late = isLate(
      { sentAt: message.sentAt, approvedAt: null },
      new Date(),
    );
    const kept = Object.assign(new TriggerMessage(), {
      threadId: thread.id,
      externalId: message.externalId,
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
    if (late) {
      void this.askWhetherToRun(kept, thread);
    } else if (thread.runId === null) {
      void this.acknowledge(thread);
    } else {
      if (question !== null && question.card === null) {
        say(
          'The agent waits for an answer first: use the buttons, or answer in Geniro. What you wrote goes to it after that.',
        );
      }
      this.attend(thread.id);
    }
  }

  /** The question a chat waits on, with its card when a reply in words can answer it. */
  private async openQuestion({
    id,
    runId,
  }: TriggerThread): Promise<{ card: TriggerCard | null } | null> {
    const asked =
      runId === null
        ? []
        : this.approvals.listByRun(runId).filter(({ question }) => question);
    if (runId === null || asked.length === 0) {
      return null;
    }
    const card =
      (await this.dao.openCards(id)).find(
        ({ requestId, answerable, messageId }) =>
          answerable && messageId !== null && requestId === asked[0]!.requestId,
      ) ?? null;
    const questions =
      card === null
        ? []
        : await this.replies.questionsOf(runId, card.requestId);
    return {
      card: asked.length === 1 && questions.length === 1 ? card : null,
    };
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
    if (await this.dao.move(message.id, from, 'failed', { reason })) {
      void this.tellStatus(thread, `Could not start: ${reason}`).catch(
        this.report('tell a failed start'),
      );
    }
  }

  /** A late message waits for its sender's word, and hears so. */
  private async askFirst(
    message: TriggerMessage,
    thread: TriggerThread,
  ): Promise<void> {
    if (await this.dao.move(message.id, 'queued', 'stale')) {
      void this.askWhetherToRun(message, thread);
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
        : thread.runId === null
          ? 'Got it, starting.'
          : 'Got it, passing it on.',
    });
    if (run && thread.runId === null) {
      await this.dao.change(thread.id, { statusMessageId: messageId });
    } else if (run) {
      this.attend(thread.id);
    }
  }

  /** The card is closed first, so one press counts once; what the source shows follows by itself. */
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
    if (!(await this.dao.closeCard(card.id))) {
      return;
    }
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
      outcome = NO_LONGER_NEEDED;
    }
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

  /** Tell what the chat has to say, then hand it what was written to it meanwhile; neither waits for the other to work. */
  private attend(threadId: string): void {
    void this.work
      .run(threadId, async () => {
        await this.replies
          .bringUpToDate(threadId)
          .catch(this.tryAgain(threadId));
        await this.handOver(threadId);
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
    for (const message of await this.dao.messagesIn('queued', threadId)) {
      const thread = await this.dao.read(threadId);
      if (
        thread === null ||
        thread.runId === null ||
        this.ports.of(thread.source) === null
      ) {
        return;
      }
      try {
        const run = await this.requireRun(thread);
        const answers = await this.answered(thread, message);
        if (!answers) {
          const working = !isTerminalRunStatus(run.status);
          const elsewhere =
            working && (await this.replies.isElsewhere(thread, run.id));
          if (
            this.approvals.awaitingFor(run.id) === 'question' ||
            (working && (elsewhere || isLate(message, new Date())))
          ) {
            return;
          }
          if (isLate(message, new Date())) {
            await this.askFirst(message, thread);
            continue;
          }
          await this.write(run, message, !working);
        }
      } catch (error) {
        if (error instanceof ConflictException && WAITS.has(error.errorCode)) {
          this.attendLater(threadId);
          return;
        }
        if (
          await this.dao.move(message.id, 'queued', 'failed', {
            reason: messageOf(error),
          })
        ) {
          void this.replies.say(thread, {
            kind: 'note',
            text: `Not sent to the agent: ${messageOf(error)}`,
          });
        }
        continue;
      }
      await this.dao.move(message.id, 'queued', 'delivered');
    }
  }

  /** The chat a message may still go to: its place is on, and it works where it was started. */
  private async requireRun(thread: TriggerThread): Promise<Run> {
    if ((await this.triggers.ofThread(thread)) === null) {
      throw new Error('this place is switched off in Geniro');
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
  ): Promise<boolean> {
    const card =
      message.cardId === null || isLate(message, new Date())
        ? null
        : await this.dao.card(message.cardId);
    if (card === null || !(await this.dao.closeCard(card.id))) {
      return false;
    }
    try {
      this.give(card, message.text);
    } catch (error) {
      if (!(error instanceof ConflictException)) {
        throw error;
      }
      this.replies.sayClosed(thread, card, NO_LONGER_NEEDED);
      return false;
    }
    this.replies.sayClosed(thread, card, 'Answered.');
    return true;
  }

  /** `ownTurn`: a turn of its own or none, so it never joins one the user began in Geniro meanwhile. */
  private async write(
    run: Run,
    message: TriggerMessage,
    ownTurn: boolean,
  ): Promise<void> {
    await (run.teamId === null
      ? this.chats.sendMessage(run.id, message.text, [], {
          clientMessageId: message.id,
          byPerson: true,
          waitForAnswer: true,
          ownTurn,
        })
      : this.executor.sendMessage(
          run.id,
          message.text,
          [],
          message.id,
          undefined,
          undefined,
          undefined,
          undefined,
          true,
          undefined,
          true,
        ));
  }

  private async link(thread: TriggerThread, runId: string): Promise<void> {
    const run = await this.runs.getById(runId, this.em.fork());
    await this.dao.change(thread.id, { runId, cwd: run?.cwd ?? null });
    this.threadOf.set(runId, thread.id);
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
      await this.dao.move(message.id, 'starting', 'stale');
      return;
    }
    await this.link(thread, run.id);
    await this.dao.move(
      message.id,
      'starting',
      (await this.items.firstUserMessage(run.id)) === null
        ? 'queued'
        : 'delivered',
    );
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
