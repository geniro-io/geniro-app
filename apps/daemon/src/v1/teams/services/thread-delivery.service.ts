import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import {
  type DeliveredWaitingMessageWire,
  type HostRowWire,
  type HostWake,
  type HostWakeOwner,
  type JoinedWords,
  type RowOrigin,
  type RunAwaiting,
  SINGLE_AGENT_NODE,
  type ThreadListAnswer,
  type ThreadListQuery,
  type ThreadListRow,
  type ThreadMessageAnswer,
  type ThreadMessageOutcome,
  type ThreadMessageReason,
  type ThreadMessageRowEntry,
  type ThreadPermission,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { HostWakeBus } from '../../agents/services/host-wake.bus';
import { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { PullRequestNewsService } from '../../agents/services/pull-request-news.service';
import {
  rowEntryOf,
  ThreadInboxService,
} from '../../agents/services/thread-inbox.service';
import { joinsRunningTurn } from '../../agents/utils/follow-up-joins';
import { speaksForUser } from '../../agents/utils/host-command-center';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { persistItemAndEmit } from '../../agents/utils/persist-item';
import { originFields } from '../../agents/utils/row-origin';
import { activityWindowOf } from '../../agents/utils/run-activity';
import {
  decodeThreadListCursor,
  encodeThreadListCursor,
} from '../../agents/utils/thread-list-cursor';
import {
  MANAGER_TITLE,
  THREAD_JOINS_PER_HOUR,
  THREAD_WAKE_PROMPT,
  THREAD_WAKES_PER_HOUR,
  threadMessageReturnedRow,
  threadMessageSentRow,
  threadMessagesPrompt,
  threadMessagesRow,
  threadWakeRow,
  UNTITLED_THREAD,
} from '../../agents/utils/thread-message-text';
import { isMessageableThread } from '../../agents/utils/thread-runs';
import { redactSecrets } from '../../diagnostics/utils/redact';
import type { ChatAskOf, HomeAskOf } from '../../machines/machines.types';
import { HomeAsks } from '../../machines/services/home-asks.service';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Run } from '../../runs/entity/run.entity';
import type { ThreadMessage } from '../../runs/entity/thread-message.entity';
import { callerKey } from '../utils/caller-key';
import { isColdAndLarge } from '../utils/prompt-cache-standing';
import {
  TeamExecutorService,
  type ThreadMessageJoinAnswer,
} from './team-executor.service';

const TIMER_MAX_MS = 2 ** 31 - 1;

interface RouteTerms {
  mayJoin: boolean;
  /** A boot sending again what a wake was already spent on. */
  resending: boolean;
  /** The user's own press, which no cost or rate limit holds back. */
  pressed?: boolean;
  /** The user's words through the command center, which wake a failed thread as the user's own message does. */
  forUser?: boolean;
}

interface Routed {
  outcome: ThreadMessageOutcome;
  reason: ThreadMessageReason | null;
}

type Routable = ThreadMessage;

function titleOf(run: Run): string {
  return redactSecrets(run.title ?? UNTITLED_THREAD);
}

/**
 * Routes a message from another thread to where it can be read: JOINED into
 * the running turn, WOKEN as a turn of its own, or left WAITING with the
 * reason in its row. A wake opens the turn and that turn's drain carries the
 * text, so a message reaches an agent by one path whichever way it opened.
 *
 * Lives in `v1/teams` because it needs both `ChatService` and
 * `TeamExecutorService`. Routing is serialized per thread.
 */
@Injectable()
export class ThreadDeliveryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ThreadDeliveryService.name);
  private readonly routing = new KeyedChain();
  /** Team runs whose lead was woken and has not ended that turn yet. */
  private readonly wakingLeads = new Set<string>();
  private runOut: NodeJS.Timeout | null = null;
  /** By thread, how many answers to its questions are on their way to the agent. */
  private readonly answersOut = new Map<string, number>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly projectDao: ProjectDao,
    private readonly inbox: ThreadInboxService,
    private readonly chats: ChatService,
    private readonly approvals: ApprovalRegistry,
    private readonly executor: TeamExecutorService,
    private readonly processes: ProcessRegistry,
    private readonly adapters: AgentAdapterRegistry,
    private readonly wakes: HostWakeBus,
    private readonly bus: AgentEventBus,
    private readonly itemDao: ItemDao,
    private readonly calls: ItemCallIndexService,
    private readonly seqs: ItemSeqAllocator,
    private readonly acts: MachineActs,
    private readonly home: HomeAsks,
    /** Absent (the positional specs): every run is this profile's. */
    @Optional() private readonly profiles?: ProfileIdentityService,
    @Optional() private readonly pullRequestNews?: PullRequestNewsService,
  ) {
    this.acts.answers('threadMessage', (toRunId, ask) =>
      this.deliver(toRunId, ask),
    );
    this.home.answers('threadMessage', (fromRunId, ask) =>
      this.sendFrom(fromRunId, ask),
    );
    this.acts.answers(
      'permissionEnded',
      async (runId, { managerRunId, permission }) => {
        await this.requireThread(runId);
        const { endedAt, word } = await this.inbox.endPermission(runId, {
          managerRunId,
          permission,
          ended: 'user',
        });
        await this.tellPermissionEnded(runId, word);
        return { endedAt };
      },
    );
    this.acts.answers(
      'permissionHeld',
      async (runId, { managerRunId, permission }) => {
        await this.requireThread(runId);
        return {
          held: await this.inbox.permissionHeld(
            runId,
            managerRunId,
            permission,
          ),
        };
      },
    );
  }

  onModuleInit(): void {
    // A status event, not a settled turn: a thread working off-turn settles
    // none, and only its status says it is done.
    this.bus.allStatuses().subscribe((event) => {
      if (
        event.status !== null &&
        event.status !== 'running' &&
        event.status !== 'pending'
      ) {
        void this.release(event.runId);
      }
    });
    // A team's lead ends a turn while the run goes on working.
    this.executor.onConversationTurnEnded((runId, caller) => {
      void this.releaseLead(runId, caller);
    });
    this.approvals.onAnswered((runId, { handedOver }) => {
      void this.tellEndsBehind(runId, handedOver);
    });
    this.inbox.onTurnStarted((runId) => {
      void this.tellPermissionEnded(runId, null);
    });
  }

  onModuleDestroy(): void {
    clearTimeout(this.runOut ?? undefined);
  }

  /**
   * Whether this run may reach other threads through `list_threads` and
   * `message_thread`, as the kind of thread it is. Read from the row, since
   * `tools/call` skips the listing's gate. The command center's manager is
   * refused: it reaches its threads through `tell_threads` alone.
   */
  async senderTarget(runId: string): Promise<'chat' | 'team' | null> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (
      run === null ||
      !isMessageableThread(run) ||
      run.commandCenter === true
    ) {
      return null;
    }
    return run.teamId === null ? 'chat' : 'team';
  }

  /**
   * One page of the other threads an agent can reach, its own project's first,
   * then the last active.
   */
  async listThreads(
    callerRunId: string,
    query: ThreadListQuery,
  ): Promise<ThreadListAnswer> {
    const em = this.em.fork();
    const projects = await this.projectDao.listAll(em);
    const names = new Map(
      projects.map((project) => [project.id, project.name]),
    );
    const projectId =
      query.project === undefined
        ? null
        : projectNamed(projects, query.project);
    if (projectId === undefined) {
      throw new BadRequestException(
        'PROJECT_NOT_FOUND',
        `No project has the id or name "${query.project}".`,
      );
    }
    const after =
      query.page === undefined ? null : decodeThreadListCursor(query.page);
    if (after === null && query.page !== undefined) {
      throw new BadRequestException(
        'INVALID_PAGE',
        'The page is not one list_threads handed out.',
      );
    }
    const caller = await this.runDao.getById(callerRunId, em);
    const page = await this.runDao.listThreads(
      {
        excludeRunId: callerRunId,
        callerProjectId: caller?.projectId ?? null,
        query: query.query ?? null,
        includeArchived: query.includeArchived === true,
        projectId,
        window: activityWindowOf(query),
        after,
        limit: query.limit,
      },
      em,
    );
    return {
      threads: page.runs.map(({ run, lastActivityAt, lastUserMessageAt }) => ({
        thread: run.id,
        title: titleOf(run),
        kind: run.teamId === null ? ('chat' as const) : ('team' as const),
        status: this.statusOf(run),
        agent: run.agentKind ?? null,
        project:
          run.projectId === null ? null : (names.get(run.projectId) ?? null),
        folder: run.cwd,
        createdAt: run.createdAt.toISOString(),
        updatedAt: run.updatedAt.toISOString(),
        lastActivityAt: lastActivityAt?.toISOString() ?? null,
        lastUserMessageAt: lastUserMessageAt?.toISOString() ?? null,
        archived: run.archivedAt !== null,
      })),
      nextPage: page.next === null ? null : encodeThreadListCursor(page.next),
    };
  }

  /** The card a thread is parked on, leaving out one that stands across turns. */
  private parkedOn(run: Run): RunAwaiting | null {
    return this.approvals.awaitingFor(run.id, (card) => card.standing === true);
  }

  /**
   * A question waits for the user: any member's in a team; in a chat, one its
   * open turn is parked on or a card that outlived its turn.
   */
  private awaitsAnswer(run: Run): boolean {
    return (
      this.parkedOn(run) === 'question' ||
      (run.teamId === null && this.chats.awaitsCardAnswer(run.id))
    );
  }

  /** What a thread is doing, as `list_threads` and the command center name it. */
  statusOf(run: Run): ThreadListRow['status'] {
    if (this.awaitsAnswer(run) || this.parkedOn(run) !== null) {
      return 'needs_user';
    }
    if (run.status === 'cancelled') {
      return 'stopped';
    }
    if (run.status === 'failed') {
      return 'failed';
    }
    return run.status === 'running' ? 'working' : 'idle';
  }

  /** Accept a message and route it. A refusal throws with the code the sender reads. */
  async send(draft: {
    from: HostWakeOwner;
    toRunId: string;
    text: string;
    replyCreditUntil?: Date | null;
    /** What the user allowed the thread: then the message is theirs, and no limit holds it back. */
    permission?: ThreadPermission;
    origin?: RowOrigin;
  }): Promise<ThreadMessageAnswer> {
    const ask = {
      kind: 'threadMessage' as const,
      toRunId: draft.toRunId,
      text: draft.text,
      memberId: draft.from.memberId,
      conversationId: draft.from.conversationId,
      replyCreditUntil: draft.replyCreditUntil?.toISOString() ?? null,
    };
    // Only a manager gives one, and it runs here: no other Geniro may ask for it.
    const answer = await (draft.permission === undefined
      ? this.home.ask(draft.from.runId, ask)
      : this.sendFrom(draft.from.runId, ask, draft.permission));
    await this.writeRow(
      draft.from.runId,
      draft.from.target === 'chat' ? null : draft.from.memberId,
      {
        ...threadMessageSentRow(
          {
            toRunId: draft.toRunId,
            title: answer.title,
            outcome: answer.outcome,
            reason: answer.reason ?? null,
            text: draft.text,
          },
          draft.from.conversationId,
        ),
        ...originFields(draft.origin),
      },
    );
    return answer;
  }

  /** On its way from the Geniro that has both threads, whichever machines they run on. */
  private async sendFrom(
    fromRunId: string,
    {
      toRunId,
      text,
      memberId,
      conversationId,
      replyCreditUntil,
    }: HomeAskOf<'threadMessage'>,
    permission?: ThreadPermission,
  ): Promise<ThreadMessageAnswer> {
    const sender = await this.runDao.getById(fromRunId, this.em.fork());
    const isTeam = (sender?.teamId ?? null) !== null;
    const ask: ChatAskOf<'threadMessage'> = {
      kind: 'threadMessage',
      text,
      sender: {
        target: isTeam ? 'team' : 'chat',
        runId: fromRunId,
        memberId,
        conversationId,
        caller: callerKey(memberId, conversationId),
        member: isTeam
          ? await this.executor.memberNameOf(fromRunId, memberId)
          : null,
        title:
          sender?.commandCenter === true
            ? MANAGER_TITLE
            : redactSecrets(sender?.title ?? UNTITLED_THREAD),
        forUser: sender !== null && speaksForUser(sender),
      },
      replyCreditUntil,
      ...(permission === undefined ? {} : { permission }),
    };
    const send = () => this.acts.ask(toRunId, ask);
    if (!this.acts.isElsewhere(toRunId)) {
      return send();
    }
    const { member, title: fromTitle, forUser, ...from } = ask.sender;
    return this.inbox.sendElsewhere(
      {
        from,
        fromMember: member,
        fromTitle,
        forUser,
        toRunId,
        text,
        replyCreditUntil:
          replyCreditUntil === null ? null : new Date(replyCreditUntil),
        permission,
      },
      send,
    );
  }

  /** Into the mailbox of a thread this Geniro runs, and on its way from there. */
  private async deliver(
    toRunId: string,
    { text, sender, replyCreditUntil, permission }: ChatAskOf<'threadMessage'>,
  ): Promise<ThreadMessageAnswer> {
    const { member, title: fromTitle, forUser, ...from } = sender;
    const accepted = await this.inbox.accept({
      from,
      fromMember: member,
      fromTitle,
      forUser,
      toRunId,
      text,
      replyCreditUntil:
        replyCreditUntil === null ? null : new Date(replyCreditUntil),
      permission,
    });
    if (permission !== undefined) {
      void this.endRunOutPermissions();
    }
    // It is in the mailbox by now, whatever came of telling the thread: no refusal.
    const { outcome, reason } = await this.routing
      .run(toRunId, (): Promise<Routed> =>
        accepted.status === 'waiting'
          ? this.route(toRunId, [accepted], {
              mayJoin: true,
              resending: false,
              pressed: permission !== undefined,
              forUser,
            })
          : Promise.resolve({ outcome: 'joined', reason: null }),
      )
      .catch((err: unknown): Routed => {
        this.logger.error(
          `run ${toRunId} could not be told of a message that waits for it: ${err instanceof Error ? err.message : String(err)}`,
        );
        return { outcome: 'waiting', reason: 'not_started' };
      });
    const target = await this.runDao.getById(toRunId, this.em.fork());
    return {
      outcome,
      ...(reason === null ? {} : { reason }),
      title: target === null ? UNTITLED_THREAD : titleOf(target),
    };
  }

  /**
   * The user's Deliver now: the message joins a running turn or opens one,
   * past the limits that hold back an agent's wake, or says why it still waits.
   */
  async deliverNow(
    runId: string,
    messageId: string,
  ): Promise<DeliveredWaitingMessageWire> {
    return this.routing.run(runId, async () => {
      const message = await this.inbox.waitingMessage(runId, messageId);
      await this.pullRequestNews?.personActed(runId);
      return this.route(runId, [message], {
        mayJoin: true,
        resending: false,
        pressed: true,
      });
    });
  }

  /** A thread that no longer waits on a question takes what waited behind it. */
  async deliverBehindAnswer(runId: string): Promise<void> {
    await this.release(runId, { mayJoin: true });
  }

  private async requireThread(runId: string): Promise<void> {
    if ((await this.runDao.getById(runId, this.em.fork())) === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
  }

  /**
   * What the user allowed a thread here ends at its time by this Geniro's own
   * clock: the one that gave it may be asleep.
   */
  async endRunOutPermissions(): Promise<void> {
    const runsOut = (permission: ThreadPermission): number =>
      Date.parse(permission.until);
    try {
      const now = Date.now();
      for (const { runId, ...over } of await this.inbox.heldPermissions(
        (permission) => runsOut(permission) <= now,
      )) {
        const { word } = await this.inbox.endPermission(runId, {
          ...over,
          ended: 'time',
        });
        await this.tellPermissionEnded(runId, word);
      }
      const held = await this.inbox.heldPermissions(() => true);
      clearTimeout(this.runOut ?? undefined);
      this.runOut =
        held.length === 0
          ? null
          : setTimeout(
              () => void this.endRunOutPermissions(),
              Math.min(
                Math.max(
                  Math.min(
                    ...held.map(({ permission }) => runsOut(permission)),
                  ) - Date.now(),
                  0,
                ),
                TIMER_MAX_MS,
              ),
            ).unref();
    } catch (err) {
      this.logger.error(
        `permissions whose time ran out: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Tell the thread that what the user allowed it is over: inside its running
   * turn, behind the answer to a question it stands on, else with its next
   * turn. It opens none. The members at work are told too, each in its own
   * turn: a lead waiting for an async call has none to pass the word on in.
   * It is over whether or not they can be told now: the word waits for them.
   */
  async tellPermissionEnded(
    runId: string,
    word: ThreadMessage | null,
  ): Promise<void> {
    try {
      if (word !== null) {
        const said = [rowEntryOf(word)];
        this.executor.tellWorkingMembers(runId, {
          text: threadMessagesPrompt(said),
          row: threadMessagesRow(said),
        });
      }
      await this.joinEnds(runId);
    } catch (err) {
      this.logger.error(
        `run ${runId} could not be told now that its permission is over: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async tellEndsBehind(
    runId: string,
    answer: Promise<void> | undefined,
  ): Promise<void> {
    this.answersOut.set(runId, (this.answersOut.get(runId) ?? 0) + 1);
    // One the agent did not get holds nothing back; whoever gave it is told.
    await Promise.resolve(answer).catch(() => undefined);
    const left = (this.answersOut.get(runId) ?? 1) - 1;
    if (left === 0) {
      this.answersOut.delete(runId);
    } else {
      this.answersOut.set(runId, left);
    }
    try {
      await this.joinEnds(runId);
    } catch (err) {
      this.logger.error(
        `run ${runId} could not be told its permission is over: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async joinEnds(runId: string): Promise<void> {
    // An answer may give a question back with the permission: its end goes behind.
    if (this.answersOut.has(runId)) {
      return;
    }
    await this.routing.run(runId, async () => {
      const ends = await this.inbox.listWaitingEnds(runId);
      if (ends.length === 0) {
        return;
      }
      const run = await this.runDao.getById(runId, this.em.fork());
      if (run === null || run.archivedAt !== null) {
        return;
      }
      await (run.teamId === null
        ? this.joinChat(run, ends, false)
        : this.joinTeam(run, ends, false));
    });
  }

  /** Wake whoever a daemon restart left owed. */
  async republishOwed(): Promise<void> {
    const owed = await this.inbox.owedRunIds();
    // A copied run's waiting messages stay as they were copied.
    for (const runId of this.profiles
      ? await this.profiles.ownedIdsOf(owed)
      : owed) {
      await this.release(runId, { resending: true });
    }
  }

  private async releaseLead(runId: string, caller: string): Promise<void> {
    try {
      const owed = await this.inbox.listOwed(runId);
      if (!this.wakingLeads.has(runId) && owed.length === 0) {
        return;
      }
      if ((await this.executor.threadLeadCaller(runId)) !== caller) {
        return;
      }
      // The woken turn ended with its message unread, and a team's status does
      // not say a stretch failed: nothing starts it again on its own.
      const failed =
        this.wakingLeads.delete(runId) &&
        owed.some((message) => message.wokeAt !== null);
      if (failed) {
        await this.inbox.setReason(
          runId,
          owed.map((message) => message.id),
          'failed',
        );
        return;
      }
      await this.release(runId);
    } catch (err) {
      this.logger.error(
        `run ${runId} could not release a thread message: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** What a thread is owed goes out now, or says why it still waits. */
  private async release(
    runId: string,
    terms: Partial<RouteTerms> = {},
  ): Promise<void> {
    try {
      await this.routing.run(runId, async () => {
        const owed = await this.inbox.listOwed(runId);
        if (owed.length > 0) {
          await this.route(runId, owed, {
            mayJoin: false,
            resending: false,
            ...terms,
          });
        }
      });
    } catch (err) {
      this.logger.error(
        `run ${runId} could not release a thread message: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async route(
    runId: string,
    messages: readonly Routable[],
    { mayJoin, resending, pressed = false, forUser = false }: RouteTerms,
  ): Promise<Routed> {
    const run = await this.runDao.getById(runId, this.em.fork());
    const [first] = messages;
    // A run copied from another profile takes no turn here: its messages
    // wait as an archived thread's do.
    if (
      run === null ||
      run.archivedAt !== null ||
      first === undefined ||
      (this.profiles !== undefined && !(await this.profiles.owns(run)))
    ) {
      return { outcome: 'waiting', reason: null };
    }
    const creditors = await this.repliesOnCredit(runId, messages);
    const routed = await this.routeTo(run, first, messages, {
      mayJoin,
      resending,
      pressed,
      forUser,
      credited: creditors.length > 0,
    });
    if (routed.outcome === 'joined' || routed.outcome === 'woken') {
      for (const threadRunId of creditors) {
        await this.inbox.spendReplyCredit(runId, threadRunId);
      }
    }
    return routed;
  }

  /**
   * The senders among `messages` that `runId` still holds a live reply credit
   * on. A credit is spent only once its reply reached the receiver, so a reply
   * held back (cold and large, a running turn) keeps it for the next attempt.
   */
  private async repliesOnCredit(
    runId: string,
    messages: readonly Routable[],
  ): Promise<string[]> {
    const awaited = await this.inbox.awaitingRepliesFrom(runId);
    if (awaited.size === 0) {
      return [];
    }
    return [
      ...new Set(
        messages
          .map((message) => message.fromRunId)
          .filter((fromRunId) => awaited.has(fromRunId)),
      ),
    ];
  }

  private async routeTo(
    run: Run,
    first: Routable,
    messages: readonly Routable[],
    {
      mayJoin,
      resending,
      pressed,
      forUser,
      credited,
    }: Required<RouteTerms> & { credited: boolean },
  ): Promise<Routed> {
    const runId = run.id;
    if (mayJoin) {
      const overBudget =
        !pressed &&
        !credited &&
        (await this.inbox.joinsInLastHour(runId)) >= THREAD_JOINS_PER_HOUR;
      const joined =
        run.teamId === null
          ? await this.joinChat(run, messages, overBudget)
          : await this.joinTeam(run, messages, overBudget);
      if (joined === 'joined') {
        return { outcome: 'joined', reason: null };
      }
      if (joined === 'busy') {
        return this.leave(runId, messages, 'running_turn');
      }
      if (joined === 'over_budget') {
        return this.leave(runId, messages, 'wake_limit');
      }
    }
    const reason = await this.whyNotWake(run, messages, {
      resending,
      pressed,
      forUser,
      credited,
    });
    if (reason !== null) {
      return this.leave(runId, messages, reason);
    }
    const woke =
      run.teamId === null
        ? await this.wakeChat(run, first, messages, resending, forUser)
        : await this.wakeTeam(run, first, messages, resending, forUser);
    if (woke === 'woken') {
      return { outcome: 'woken', reason: null };
    }
    // A refusal on a live run is a Stop on its way: its status stamps the rows.
    return this.leave(
      runId,
      messages,
      woke === 'busy' || run.status === 'running'
        ? 'running_turn'
        : 'not_started',
    );
  }

  private async leave(
    runId: string,
    messages: readonly Routable[],
    reason: ThreadMessageReason,
  ): Promise<Routed> {
    await this.inbox.setReason(
      runId,
      messages.map((message) => message.id),
      reason,
    );
    return { outcome: 'waiting', reason };
  }

  private async joinChat(
    run: Run,
    messages: readonly Routable[],
    overBudget: boolean,
  ): Promise<ThreadMessageJoinAnswer> {
    if (!this.processes.has(run.id)) {
      return 'idle';
    }
    if (this.awaitsAnswer(run)) {
      return 'question';
    }
    const adapter =
      run.agentKind === null
        ? undefined
        : this.adapters.all().get(run.agentKind);
    const followUp = adapter?.getConfig().followUp;
    if (followUp === undefined || !joinsRunningTurn(followUp)) {
      return 'busy';
    }
    if (overBudget) {
      return 'over_budget';
    }
    const deliveryId = randomUUID();
    // Delivered BEFORE the send: a drop reported at once must find its row.
    const said = (
      await this.inbox.markDelivered(
        run.id,
        messages.map((message) => message.id),
        deliveryId,
      )
    ).map(rowEntryOf);
    try {
      await this.chats.sendMessage(run.id, threadMessagesPrompt(said), [], {
        joinOnly: true,
        hostRow: threadMessagesRow(said),
        deliveryId,
        joins: () => this.wordsOf(said),
      });
      return 'joined';
    } catch (err) {
      await this.inbox.returnDropped([deliveryId]);
      if (err instanceof ConflictException) {
        return err.errorCode === 'RUN_NOT_RUNNING' ? 'idle' : 'busy';
      }
      throw err;
    }
  }

  private async joinTeam(
    run: Run,
    messages: readonly Routable[],
    overBudget: boolean,
  ): Promise<ThreadMessageJoinAnswer> {
    const deliveryId = randomUUID();
    const said = (
      overBudget
        ? messages
        : await this.inbox.markDelivered(
            run.id,
            messages.map((message) => message.id),
            deliveryId,
          )
    ).map(rowEntryOf);
    const answer = await this.executor.joinThreadMessage(run.id, {
      words: () => this.wordsOf(said),
      deliveryId,
      overBudget,
      onDropped: () => {
        void this.returnJoined(run.id, deliveryId);
      },
    });
    if (answer !== 'joined') {
      await this.inbox.returnDropped([deliveryId]);
    }
    return answer;
  }

  private wordsOf(messages: readonly ThreadMessageRowEntry[]): JoinedWords {
    const given = this.inbox.handOver(messages);
    return {
      prompt: threadMessagesPrompt(given),
      row: threadMessagesRow(given),
    };
  }

  /** The lead's turn gave a joined message back and has ended: it never throws. */
  private async returnJoined(runId: string, deliveryId: string): Promise<void> {
    try {
      const returned = await this.inbox.returnDropped([deliveryId]);
      if (returned.titles.length > 0) {
        await this.writeRow(
          runId,
          null,
          threadMessageReturnedRow(returned.titles),
        );
        await this.release(runId);
      }
    } catch (err) {
      this.logger.error(
        `run ${runId} could not take back a thread message: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Why no turn opens for these messages, or null when one may. */
  private async whyNotWake(
    run: Run,
    messages: readonly Routable[],
    {
      resending,
      pressed,
      forUser,
      credited,
    }: Omit<Required<RouteTerms>, 'mayJoin'> & { credited: boolean },
  ): Promise<ThreadMessageReason | null> {
    if (run.status === 'cancelled') {
      return 'stopped';
    }
    if (run.status === 'failed' && !forUser) {
      return 'failed';
    }
    if (run.status === 'pending') {
      return 'not_started';
    }
    if (this.awaitsAnswer(run)) {
      return 'question';
    }
    // After a restart the wake already spent on them goes out again, uncounted.
    // Anywhere else a turn came and left them, so another turn is another wake.
    if (
      pressed ||
      (resending && messages.some((message) => message.wokeAt !== null))
    ) {
      return null;
    }
    if (await this.isCold(run)) {
      return 'cold_and_large';
    }
    if (credited) {
      return null;
    }
    return (await this.inbox.wakesInLastHour(run.id)) >= THREAD_WAKES_PER_HOUR
      ? 'wake_limit'
      : null;
  }

  private async isCold(run: Run): Promise<boolean> {
    if (run.teamId !== null) {
      const facts = await this.executor.leadCacheFacts(run.id);
      return facts !== null && isColdAndLarge(facts, Date.now());
    }
    const expiresAt = run.promptCacheExpiresAt?.getTime() ?? null;
    const ttl = run.promptCacheTtlMs;
    return isColdAndLarge(
      {
        endedAt: expiresAt === null || ttl === null ? null : expiresAt - ttl,
        promptCacheTtlMs: ttl,
        contextTokens: run.contextTokens,
        contextWindowTokens: run.contextWindowTokens,
      },
      Date.now(),
    );
  }

  private async spendWake(
    runId: string,
    first: Routable,
    messages: readonly Routable[],
    resending: boolean,
  ): Promise<void> {
    if (!resending || !messages.some((message) => message.wokeAt !== null)) {
      await this.inbox.markWoken(runId, first);
    }
    await this.inbox.setReason(
      runId,
      messages.map((message) => message.id),
      null,
    );
  }

  private async wakeChat(
    run: Run,
    first: Routable,
    messages: readonly Routable[],
    resending: boolean,
    revivesFailed: boolean,
  ): Promise<'woken'> {
    await this.spendWake(run.id, first, messages, resending);
    const wake: HostWake = {
      key: `thread-message:${run.id}`,
      owner: {
        target: 'chat',
        runId: run.id,
        memberId: SINGLE_AGENT_NODE,
        conversationId: null,
        caller: SINGLE_AGENT_NODE,
      },
      prompt: THREAD_WAKE_PROMPT,
      row: threadWakeRow(first.fromRunId, first.fromTitle),
      note: null,
      onDelivered: () => undefined,
      stale: () => this.wakeIsStale(run.id, revivesFailed),
    };
    this.wakes.publish(wake);
    return 'woken';
  }

  /** Nothing left to read, or the thread must not start on its own. */
  private async wakeIsStale(
    runId: string,
    revivesFailed: boolean,
  ): Promise<boolean> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (
      run === null ||
      run.archivedAt !== null ||
      run.status === 'cancelled' ||
      (run.status === 'failed' && !revivesFailed)
    ) {
      return true;
    }
    return (await this.inbox.listOwed(runId)).length === 0;
  }

  private async wakeTeam(
    run: Run,
    first: Routable,
    messages: readonly Routable[],
    resending: boolean,
    revivesFailed: boolean,
  ): Promise<'woken' | 'busy' | 'refused'> {
    // The woken turn's drain has not run yet, and it takes these too.
    if (this.wakingLeads.has(run.id)) {
      return 'woken';
    }
    // A dropped wake leaves the rows waiting: the next pass's drain takes
    // them, and a stop comes back here as a status.
    const woke = await this.executor.wakeLeadForThreadMessage(
      run.id,
      THREAD_WAKE_PROMPT,
      threadWakeRow(first.fromRunId, first.fromTitle),
      () => {
        this.wakingLeads.delete(run.id);
      },
      revivesFailed,
    );
    if (woke === 'woken') {
      this.wakingLeads.add(run.id);
      await this.spendWake(run.id, first, messages, resending);
    }
    return woke;
  }

  /** One host row in a thread. Never throws; a deleted run gets no row. */
  private async writeRow(
    runId: string,
    memberId: string | null,
    row: HostRowWire,
  ): Promise<void> {
    try {
      const em = this.em.fork();
      if ((await this.runDao.getById(runId, em)) === null) {
        return;
      }
      await persistItemAndEmit(
        {
          itemDao: this.itemDao,
          bus: this.bus,
          calls: this.calls,
          seqs: this.seqs,
        },
        em,
        {
          runId,
          memberId,
          seq: await this.seqs.reserve(runId),
          kind: 'system',
          role: null,
          payload: row,
        },
      );
    } catch (err) {
      this.logger.error(
        `run ${runId} could not write a thread message row: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

function projectNamed(
  projects: readonly { id: string; name: string }[],
  wanted: string,
): string | undefined {
  const folded = wanted.trim().toLowerCase();
  return (
    projects.find((project) => project.id === wanted) ??
    projects.find((project) => project.name.trim().toLowerCase() === folded)
  )?.id;
}
