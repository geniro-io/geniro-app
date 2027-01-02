import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';

import {
  type CapturedPullRequest,
  type HostRowWire,
  type HostWake,
  PULL_REQUEST_MAX_TRIES,
  type PullRequestFixConfig,
  type PullRequestFollowReadings,
  type PullRequestFollowView,
  type PullRequestNeedsUser,
  type PullRequestReading,
  type RunPullRequestFix,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { PullRequestFollowDao } from '../../agents/dao/pull-request-follow.dao';
import { RunDao } from '../../agents/dao/run.dao';
import {
  AgentActivityService,
  DETACHED_WORK_MS,
} from '../../agents/services/agent-activity.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { CodeAccountService } from '../../agents/services/code-account.service';
import { HostWakeBus } from '../../agents/services/host-wake.bus';
import { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import { MonitorRegistry } from '../../agents/services/monitor.registry';
import {
  type LoweredFlag,
  NotifyBroker,
} from '../../agents/services/notify.broker';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import {
  greenPatch,
  PERSON_ACTED,
  prKeysOf,
  PullRequestNewsService,
  toldNamesOf,
  toldPatch,
} from '../../agents/services/pull-request-news.service';
import { parseJsonColumn } from '../../agents/utils/json-util';
import { persistItemAndEmit } from '../../agents/utils/persist-item';
import { readRunPullRequests } from '../../agents/utils/pull-request-capture';
import {
  PULL_REQUEST_WAKE_PROMPT,
  pullRequestMergedRow,
  pullRequestWakeRow,
} from '../../agents/utils/pull-request-news-text';
import {
  parsePullRequestUrl,
  pullRequestLabel,
  pullRequestOutcomeKey,
  type PullRequestRef,
  storedRefFields,
} from '../../agents/utils/pull-request-ref';
import { rateLimitRowOf } from '../../agents/utils/run-rate-limit';
import { readRestartContinuation } from '../../agents/utils/run-restart-continuation';
import { isMessageableThread } from '../../agents/utils/thread-runs';
import type { PullRequestFollow } from '../../runs/entity/pull-request-follow.entity';
import type { Run } from '../../runs/entity/run.entity';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import { ThreadDeliveryService } from '../../teams/services/thread-delivery.service';
import { callerNodeOf } from '../../teams/utils/caller-key';
import { resetInstantFrom } from '../../teams/utils/reset-instant';
import type {
  DueFollows,
  MergeAsk,
  MergedPullRequest,
} from '../pull-requests.types';
import {
  ENDED_FOLLOW,
  type FollowState,
  followStep,
  isUnattended,
  READ_RARELY_MS,
} from '../utils/follow-step';
import { type ReadingVerdict, readingVerdict } from '../utils/reading-verdict';
import {
  namesPullRequest,
  type ThreadFacts,
  threadGate,
} from '../utils/thread-gate';
import { MergeAskService } from './merge-ask.service';

const UNREAD_AGAIN_MS = 5 * 60_000;
const PRESSED_AGAIN_MS = 60_000;
/** How long news waits for what another host is about to say. */
const GATHER_HOSTS_MS = 5_000;
/** The longest a commit's checks keep the Mac awake. */
export const AWAKE_FOR_CHECKS_MS = 60 * 60_000;
/** Runs quiet for longer than this get no record at a start; the user's press still makes one. */
const RECENT_MS = 7 * 24 * 60 * 60_000;
/** Newest system rows searched for the row of news a restart cut off. */
const DELIVERY_ROWS_SEARCHED = 100;

const iso = (at: number): string => new Date(at).toISOString();

/** What a report leaves to do once its records are written. */
interface Aftermath {
  announce: Set<string>;
  lower: Pick<PullRequestFollow, 'runId' | 'flagSeq'>[];
  call: { followId: string; key: string }[];
  /** Threads to open a turn in, and whether the user pressed for it. */
  wake: Map<string, boolean>;
}

/**
 * Follows every pull request the threads opened until it is merged or closed:
 * Electron main reads them ({@link due}, {@link report}), this service decides
 * what is news, sends it to the thread once, counts the tries at trouble and
 * calls the user after the third. It writes nothing to a host.
 *
 * Above `agents` and `teams`, since a turn is opened in either; what a turn
 * takes is `PullRequestNewsService`'s.
 */
@Injectable()
export class PullRequestFollowService implements OnModuleInit {
  private readonly logger = new Logger(PullRequestFollowService.name);
  /** Threads with a wake of ours on its way. */
  private readonly waking = new Set<string>();
  private readonly freeSince = new Map<string, number>();
  /** Until when each new commit's checks keep the Mac awake, by follow. */
  private readonly awake = new Map<string, number>();
  private readonly shelved = new Map<string, boolean>();
  /** The pull requests read as merged, which they stay: what a request to merge is closed by. */
  private readonly mergedPrKeys = new Set<string>();

  constructor(
    private readonly em: EntityManager,
    private readonly follows: PullRequestFollowDao,
    private readonly news: PullRequestNewsService,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly bus: AgentEventBus,
    private readonly notify: NotifyBroker,
    private readonly profiles: ProfileIdentityService,
    private readonly monitors: MonitorRegistry,
    private readonly processes: ProcessRegistry,
    private readonly sessions: AgentSessionRegistry,
    private readonly adapters: AgentAdapterRegistry,
    private readonly activity: AgentActivityService,
    private readonly wakes: HostWakeBus,
    private readonly threads: ThreadDeliveryService,
    private readonly approvals: ApprovalRegistry,
    private readonly executor: TeamExecutorService,
    private readonly calls: ItemCallIndexService,
    private readonly seqs: ItemSeqAllocator,
    private readonly mergeAsks: MergeAskService,
    private readonly codeAccounts: CodeAccountService,
  ) {}

  onModuleInit(): void {
    this.news.onHomesSwitched(() => {
      void this.settleAll().catch((error: unknown) => {
        this.logger.warn(
          `switches of a Mac not applied: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    });
    this.bus.allPullRequestsCaptured().subscribe(({ runId, pullRequests }) => {
      this.quietly(runId, () => this.captured(runId, pullRequests));
    });
    this.bus.allStatuses().subscribe(({ runId, status }) => {
      if (status === 'running' || status === 'pending') {
        this.freeSince.delete(runId);
      } else if (status !== null) {
        this.freeSince.set(runId, Date.now());
        this.quietly(runId, () => this.turnEnded(runId));
      }
    });
    this.executor.onConversationTurnEnded((runId, caller) => {
      if (this.waking.has(runId)) {
        this.quietly(runId, async () => {
          if ((await this.executor.threadLeadCaller(runId)) === caller) {
            this.waking.delete(runId);
          }
        });
      }
    });
    this.bus.allChanged().subscribe((runs) => {
      for (const run of runs) {
        const shelved = run.archivedAt !== null;
        if (
          run.pullRequests.length > 0 &&
          this.shelved.get(run.id) !== shelved
        ) {
          this.shelved.set(run.id, shelved);
          this.quietly(run.id, () => this.receiversMoved(run.id));
        }
      }
    });
    this.bus.allDeleted().subscribe((runId) => {
      this.freeSince.delete(runId);
      this.waking.delete(runId);
      this.shelved.delete(runId);
      this.quietly(runId, async () => {
        await this.rebalance(await this.news.forgetRun(runId));
      });
    });
    this.notify.onLowered((lowered) => {
      this.quietly(lowered.runId, () => this.flagLowered(lowered));
    });
    this.activity.useAwaitedChecks(() => {
      const now = Date.now();
      return [...this.awake.values()].some((until) => until > now);
    });
  }

  private quietly(runId: string, work: () => Promise<void>): void {
    void work().catch((err: unknown) => {
      this.logger.error(
        `run ${runId}: could not follow its pull requests: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  /** Give the recent threads' pull requests the records a stop or an older build left out. */
  async fillMissing(): Promise<void> {
    const em = this.em.fork();
    const runs = await this.profiles.ownedOf(
      await this.runDao.getAll(
        {
          pullRequests: { $ne: null },
          archivedAt: null,
          updatedAt: { $gte: new Date(Date.now() - RECENT_MS) },
        },
        { disableIdentityMap: true },
        em,
      ),
    );
    for (const run of runs) {
      await this.news.write(() => this.ensureAll(run));
    }
    const openers = await this.news.openers();
    await this.rebalance(
      [...openers].flatMap(([key, runIds]) => (runIds.size > 1 ? [key] : [])),
    );
  }

  /**
   * The pull requests to read now, longest unread first, and whether any is still open to follow.
   * A thread asking to merge has its own read whatever the switches say, and its ended ones too.
   */
  async due(): Promise<DueFollows> {
    if (this.news.fixConfig() === null) {
      return { follows: [], anyOpen: false };
    }
    const em = this.em.fork();
    const now = Date.now();
    const asked = await this.askedFollows(
      await this.mergeAsks.settle(this.mergedPrKeys),
    );
    const open = await this.follows.listOpen(em);
    const receivers = new Map(
      (
        await this.profiles.ownedOf(
          await this.runDao.pullRequestReceivers(
            [...new Set(open.map((follow) => follow.runId))],
            em,
          ),
        )
      ).map((run) => [run.id, run]),
    );
    const receiverOf = (follow: PullRequestFollow) => {
      const run = receivers.get(follow.runId);
      return run?.archivedAt === null ? run : null;
    };
    const live = open.filter((follow) => {
      const run = receiverOf(follow);
      return (
        run !== null && (follow.sendNow || this.news.fixOf(follow, run).on)
      );
    });
    const read = new Map(
      [
        ...live,
        ...asked.filter(
          (follow) => follow.phase === 'ended' || receiverOf(follow) !== null,
        ),
      ].map((follow) => [follow.id, follow]),
    );
    return {
      follows: [...read.values()]
        .filter(
          (follow) =>
            follow.nextReadAt === null || Date.parse(follow.nextReadAt) <= now,
        )
        .sort((a, b) => (a.nextReadAt ?? '').localeCompare(b.nextReadAt ?? ''))
        .flatMap((follow) => {
          const ref = parsePullRequestUrl(follow.url);
          return ref === null
            ? []
            : [{ followId: follow.id, pullRequest: wireRefOf(ref) }];
        }),
      anyOpen: live.some(
        (follow) => follow.sendNow || !isUnattended(follow, now),
      ),
    };
  }

  /** The records of what each request to merge still waits on, made now where there are none. */
  private async askedFollows(
    asks: readonly MergeAsk[],
  ): Promise<PullRequestFollow[]> {
    const found: PullRequestFollow[] = [];
    for (const { run } of asks) {
      const records = await this.news.write(() => this.ensureAll(run));
      found.push(
        ...records.filter((follow) => !this.mergedPrKeys.has(follow.prKey)),
      );
    }
    return found;
  }

  /** What main read, and everything it leads to. */
  async report({ readings }: PullRequestFollowReadings): Promise<void> {
    const after: Aftermath = {
      announce: new Set(),
      lower: [],
      call: [],
      wake: new Map(),
    };
    for (const { followId, reading } of readings) {
      try {
        await this.news.write(() => this.take(followId, reading, after));
      } catch (err) {
        this.logger.error(
          `a pull request's reading was not taken: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    for (const [runId, pressed] of after.wake) {
      this.quietly(runId, () => this.wakeOrTakeBack(runId, pressed));
    }
    for (const follow of after.lower) {
      await this.news.lowerFlag(follow);
    }
    for (const { followId, key } of after.call) {
      await this.callUser(followId, key);
    }
    await this.news.announceAll(after.announce);
  }

  private async take(
    followId: string,
    reading: PullRequestReading | null,
    after: Aftermath,
  ): Promise<void> {
    const em = this.em.fork();
    const now = Date.now();
    const [found] = await this.follows.byIds([followId], em);
    if (found === undefined) {
      return;
    }
    if (reading?.state === 'merged') {
      this.mergedPrKeys.add(found.prKey);
    }
    if (found.phase === 'ended') {
      await this.follows.patch(
        followId,
        {
          nextReadAt: iso(
            now + (reading === null ? UNREAD_AGAIN_MS : READ_RARELY_MS),
          ),
        },
        em,
      );
      return;
    }
    if (reading === null) {
      await this.follows.patch(
        followId,
        {
          nextReadAt: iso(
            now + (found.sendNow ? PRESSED_AGAIN_MS : UNREAD_AGAIN_MS),
          ),
        },
        em,
      );
      return;
    }
    const run = await this.runDao.getById(found.runId, em);
    if (
      run === null ||
      run.archivedAt !== null ||
      !(await this.profiles.owns(run))
    ) {
      return;
    }
    if (await this.belongsToAnother(found, reading)) {
      await this.follows.patch(
        followId,
        { account: reading.author, nextReadAt: iso(now) },
        em,
      );
      return;
    }
    const follow = await this.withRowWritten(found, em);
    const before = stateOf(follow);
    const verdict = readingVerdict(before, reading, now);
    const facts = await this.threadFacts(run, follow, verdict, em);
    if (facts.working) {
      this.freeSince.delete(run.id);
    } else if (!this.freeSince.has(run.id)) {
      this.freeSince.set(run.id, now);
    }
    const fixOn = this.news.fixOf(follow, run).on;
    const { patch, action, nextReadAt } = followStep(
      before,
      verdict,
      {
        gate: threadGate(facts, now, follow.sendNow),
        fixOn,
        waking: this.waking.has(run.id),
        freeSince: this.freeSince.get(run.id) ?? null,
        updatedAt: reading.updatedAt,
      },
      now,
    );
    const lowers = verdict.kind === 'healthy' || action === 'end';
    const { toldNames, ...rest } = patch;
    const written: Partial<PullRequestFollow> = {
      ...rest,
      ...(toldNames === undefined
        ? {}
        : { toldNames: JSON.stringify(toldNames) }),
      ...(patch.phase === 'owed' ? {} : { delivery: null }),
      ...(action === 'send' ? { delivery: randomUUID() } : {}),
      ...(lowers ? { flagSeq: null, flagKey: null } : {}),
      nextReadAt: nextReadAt === null ? null : iso(nextReadAt),
    };
    await this.follows.patch(followId, written, em);
    if (verdict.kind === 'news') {
      this.news.hold(followId, { key: verdict.key, found: verdict.trouble });
    } else if (verdict.kind === 'healthy' && verdict.green !== null) {
      this.news.hold(followId, { key: verdict.key, found: verdict.green });
    } else if (patch.phase !== 'owed') {
      this.news.hold(followId, null);
    }
    this.keepAwake(
      followId,
      fixOn && verdict.kind === 'wait' && !isUnattended(follow, now)
        ? Date.parse(verdict.track.headSeenAt ?? '') + AWAKE_FOR_CHECKS_MS
        : null,
    );
    if (lowers) {
      after.lower.push(follow);
    }
    if (action === 'call' && verdict.kind === 'news') {
      after.call.push({ followId, key: verdict.key });
    }
    // A wake already on its way takes this news too, unless the user's press must reopen the thread.
    if (
      action === 'send' &&
      (follow.sendNow || after.wake.has(run.id) || !this.waking.has(run.id))
    ) {
      this.waking.add(run.id);
      after.wake.set(
        run.id,
        follow.sendNow || (after.wake.get(run.id) ?? false),
      );
    }
    after.announce.add(follow.prKey);
  }

  /**
   * Whether GitHub names another account signed in here as the author: the one
   * the follow was made with was a guess, or `gh`'s own active one that has
   * changed since. It is then read again as its author instead of let go.
   */
  private async belongsToAnother(
    { account }: PullRequestFollow,
    { host, state, author, viewer }: PullRequestReading,
  ): Promise<boolean> {
    return (
      host === 'github' &&
      state === 'open' &&
      author !== viewer &&
      author.toLowerCase() !== account?.toLowerCase() &&
      (await this.codeAccounts.isUsable(author))
    );
  }

  private keepAwake(followId: string, until: number | null): void {
    if (until === null) {
      this.awake.delete(followId);
    } else {
      this.awake.set(followId, until);
    }
  }

  /**
   * News still owed with no wake on its way was cut off by a restart: its row
   * says whether the agent had it.
   */
  private async withRowWritten(
    follow: PullRequestFollow,
    em: EntityManager,
  ): Promise<PullRequestFollow> {
    if (
      follow.phase !== 'owed' ||
      follow.delivery === null ||
      follow.headSha === null ||
      this.waking.has(follow.runId)
    ) {
      return follow;
    }
    const rows = await this.itemDao.newestRowsOfKinds(
      follow.runId,
      ['system'],
      DELIVERY_ROWS_SEARCHED,
      em,
    );
    const row = rows
      .flatMap(
        (item) =>
          (parseJsonColumn(item.payload) as HostRowWire | null)
            ?.pullRequestChecks ?? [],
      )
      .find((entry) => entry.delivery === follow.delivery);
    if (row === undefined) {
      return follow;
    }
    const patch =
      row.passed === true
        ? greenPatch(follow, follow.headSha)
        : toldPatch(follow.tries, {
            key: row.key,
            sha: follow.headSha,
            names: row.failed,
            at: iso(Date.now()),
          });
    await this.follows.patch(follow.id, patch, em);
    return Object.assign(follow, patch);
  }

  private async threadFacts(
    run: Run,
    follow: PullRequestFollow,
    verdict: ReadingVerdict,
    em: EntityManager,
  ): Promise<ThreadFacts> {
    const limited =
      run.status === 'failed'
        ? await rateLimitRowOf(
            this.itemDao,
            this.adapters,
            run.id,
            run.agentKind,
            em,
          )
        : null;
    const ref = parsePullRequestUrl(follow.url);
    return {
      status: run.status,
      limit:
        limited === null
          ? null
          : {
              liftsAt:
                limited.failure.resetsAt === null
                  ? null
                  : resetInstantFrom(limited.failure.resetsAt, limited.at),
            },
      continuesItself: run.teamId !== null && limited !== null,
      held:
        readRestartContinuation(run.restartContinuation ?? null)?.held === true,
      question:
        this.threads.statusOf(run) === 'needs_user' ||
        this.approvals.awaitingFor(run.id) !== null,
      working:
        run.status === 'running' ||
        this.processes.has(run.id) ||
        this.sessions.worksBetweenTurns(DETACHED_WORK_MS, run.id),
      watches:
        ref !== null &&
        this.monitors
          .stillRunning(run.id)
          .some(({ command, description }) =>
            namesPullRequest(`${description}\n${command}`, ref),
          ),
      checksOverAt:
        verdict.kind === 'news' || verdict.kind === 'healthy'
          ? Date.parse(verdict.track.settledAt ?? '')
          : Date.now(),
      folderGone: run.cwd !== null && !existsSync(run.cwd),
    };
  }

  private async callUser(followId: string, key: string): Promise<void> {
    const [follow] = await this.follows.byIds([followId]);
    if (
      follow?.needsUser === undefined ||
      follow.needsUser === null ||
      follow.dismissedKey === key ||
      (follow.needsUser === 'unattended' &&
        follow.unattendedKey !== null &&
        follow.unattendedKey !== key)
    ) {
      return;
    }
    if (follow.flagSeq !== null) {
      if (follow.flagKey !== key) {
        await this.follows.patch(followId, { flagKey: key });
      }
      return;
    }
    const flagSeq = await this.notify.raiseByGeniro(
      follow.runId,
      callSentence(follow, follow.needsUser),
    );
    if (flagSeq !== null) {
      await this.follows.patch(followId, {
        flagSeq,
        flagKey: key,
        ...(follow.needsUser === 'unattended' ? { unattendedKey: key } : {}),
      });
    }
  }

  private async flagLowered({ runId, seq, by }: LoweredFlag): Promise<void> {
    await this.news.write(async () => {
      for (const follow of await this.follows.receivedBy(runId)) {
        if (follow.flagSeq === seq) {
          await this.follows.patch(follow.id, {
            flagSeq: null,
            flagKey: null,
            ...(by === 'dismiss' ? { dismissedKey: follow.flagKey } : {}),
          });
        }
      }
    });
  }

  private async wakeOrTakeBack(runId: string, pressed: boolean): Promise<void> {
    try {
      if (!pressed) {
        await this.gatherHosts(runId);
      }
      await this.wake(runId, pressed);
    } catch (err) {
      await this.notStarted(runId, 1);
      throw err;
    }
  }

  /** Hosts report one by one, so a thread with pull requests on several waits for the others: one turn takes it all. */
  private async gatherHosts(runId: string): Promise<void> {
    const hosts = new Set(
      (await this.follows.receivedBy(runId)).map(
        (follow) => new URL(follow.url).host,
      ),
    );
    if (hosts.size > 1) {
      await delay(GATHER_HOSTS_MS, undefined, { ref: false });
    }
  }

  /** Open the thread a turn; the news is what that turn drains. */
  private async wake(runId: string, pressed: boolean): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      this.waking.delete(runId);
      return;
    }
    if (run.teamId === null) {
      this.wakes.publish(
        this.hostWake(run, pressed, SINGLE_AGENT_NODE, SINGLE_AGENT_NODE),
      );
      return;
    }
    const caller = await this.executor.threadLeadCaller(runId);
    if (pressed && caller !== null) {
      this.wakes.publish(
        this.hostWake(run, pressed, callerNodeOf(caller), caller),
      );
      return;
    }
    if (await this.nothingToWakeFor(runId, pressed)) {
      this.waking.delete(runId);
      return;
    }
    const woke = await this.executor.wakeLeadForThreadMessage(
      runId,
      PULL_REQUEST_WAKE_PROMPT,
      pullRequestWakeRow(),
      () => {
        this.quietly(runId, () => this.notStarted(runId, 1));
      },
    );
    if (woke === 'busy') {
      await this.notStarted(runId, 0);
    } else if (woke === 'refused') {
      await this.notStarted(runId, 1);
    }
  }

  private hostWake(
    run: Run,
    pressed: boolean,
    memberId: string,
    caller: string,
  ): HostWake {
    return {
      key: `pull-request:${run.id}`,
      owner: {
        target: run.teamId === null ? 'chat' : 'team',
        runId: run.id,
        memberId,
        conversationId: null,
        caller,
      },
      prompt: PULL_REQUEST_WAKE_PROMPT,
      row: pullRequestWakeRow(),
      note: null,
      onDelivered: () => {
        this.waking.delete(run.id);
      },
      onDropped: () => {
        this.quietly(run.id, () =>
          this.notStarted(run.id, PULL_REQUEST_MAX_TRIES),
        );
      },
      stale: async () => {
        const stale = await this.nothingToWakeFor(run.id, pressed);
        if (stale) {
          this.waking.delete(run.id);
        }
        return stale;
      },
      ...(pressed ? { reopens: true as const } : {}),
    };
  }

  /** Whether the news was taken or withdrawn since, or the user stopped the thread. */
  private async nothingToWakeFor(
    runId: string,
    pressed: boolean,
  ): Promise<boolean> {
    const run = await this.runDao.getById(runId, this.em.fork());
    return (
      run === null ||
      run.archivedAt !== null ||
      (!pressed && run.status === 'cancelled') ||
      !(await this.follows.receivedBy(runId)).some(
        (follow) => follow.phase === 'owed',
      )
    );
  }

  /** The turn never began: the news goes back to being watched, and the failures are counted. */
  private async notStarted(runId: string, failures: number): Promise<void> {
    this.waking.delete(runId);
    const run = await this.runDao.getById(runId, this.em.fork());
    const ended =
      run === null || run.archivedAt !== null || run.status === 'cancelled';
    await this.patchReceived(runId, (follow) =>
      follow.phase === 'owed'
        ? {
            phase: 'watching',
            delivery: null,
            startFailures: follow.startFailures + (ended ? 0 : failures),
            nextReadAt: iso(Date.now()),
          }
        : null,
    );
  }

  private async turnEnded(runId: string): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return;
    }
    await this.patchReceived(runId, (follow) => ({
      nextReadAt: iso(Date.now()),
      ...(follow.phase === 'told' && !this.news.fixOf(follow, run).on
        ? { phase: 'watching' as const, waitsFor: 'off' as const }
        : {}),
    }));
  }

  private async patchReceived(
    runId: string,
    change: (follow: PullRequestFollow) => Partial<PullRequestFollow> | null,
  ): Promise<void> {
    const changed = await this.news.write(async () => {
      const em = this.em.fork();
      const keys: string[] = [];
      for (const follow of await this.follows.receivedBy(runId, em)) {
        const patch = change(follow);
        if (patch !== null) {
          await this.follows.patch(follow.id, patch, em);
          keys.push(follow.prKey);
        }
      }
      return keys;
    });
    if (changed.length > 0) {
      await this.news.announceAll(changed);
    }
  }

  private async captured(
    runId: string,
    pullRequests: readonly CapturedPullRequest[],
  ): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return;
    }
    const openedAt = new Map(
      pullRequests.map((pullRequest) => [
        pullRequestOutcomeKey(pullRequest),
        pullRequest.occurredAt,
      ]),
    );
    for (const key of openedAt.keys()) {
      await this.news.noteOpened(runId, key);
    }
    await this.news.write(() => this.ensureAll(run, openedAt));
    await this.rebalance(openedAt.keys());
    await this.news.announceAll(openedAt.keys());
  }

  /** A record for every pull request the run opened, or for those `openedAt` names. */
  private async ensureAll(
    run: Run,
    openedAt?: ReadonlyMap<string, string>,
  ): Promise<PullRequestFollow[]> {
    if (!isFollowed(run) || !(await this.profiles.owns(run))) {
      return [];
    }
    const em = this.em.fork();
    const opened = readRunPullRequests(run.pullRequests).filter(
      (pullRequest) =>
        openedAt === undefined ||
        openedAt.has(pullRequestOutcomeKey(pullRequest)),
    );
    const siblings = await this.follows.byKeys(prKeysOf(run), em);
    const known = new Map(siblings.map((follow) => [follow.prKey, follow]));
    const missing = opened.filter(
      (pullRequest) => !known.has(pullRequestOutcomeKey(pullRequest)),
    );
    const times =
      openedAt !== undefined || missing.length === 0
        ? null
        : await this.itemDao.earliestToolResultTimes(
            run.id,
            missing.map((pullRequest) => pullRequest.seq),
            em,
          );
    const account =
      missing.length === 0 ? null : await this.codeAccounts.loginOfWork(run);
    const now = Date.now();
    for (const pullRequest of missing) {
      const prKey = pullRequestOutcomeKey(pullRequest);
      const at =
        openedAt?.get(prKey) ??
        (times?.get(pullRequest.seq) ?? run.createdAt).toISOString();
      const inherited = siblings
        .filter(
          (follow) =>
            follow.tries > 0 && follow.toldAt !== null && follow.toldAt <= at,
        )
        .reduce<PullRequestFollow | null>(
          (most, follow) =>
            most === null || follow.tries > most.tries ? follow : most,
          null,
        );
      const created = await this.follows.create(
        {
          runId: run.id,
          prKey,
          url: pullRequest.url,
          account,
          openedAt: at,
          nextReadAt: iso(now),
          tries: inherited?.tries ?? 0,
          toldNames: inherited?.toldNames ?? null,
        },
        em,
      );
      known.set(prKey, created);
      if (openedAt !== undefined && this.news.fixOf(created, run).on) {
        this.keepAwake(created.id, now + AWAKE_FOR_CHECKS_MS);
      }
    }
    return [...known.values()];
  }

  private async receiversMoved(runId: string): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return;
    }
    const keys = prKeysOf(run);
    await this.rebalance(keys);
    if (run.archivedAt === null) {
      await this.patchReceived(runId, () => ({ nextReadAt: iso(Date.now()) }));
    }
  }

  /** The oldest thread on the desk that opened a pull request receives its news; the last one gone takes the record with it. */
  private async rebalance(prKeys: Iterable<string>): Promise<void> {
    const moved: PullRequestFollow[] = [];
    const openers = await this.news.openers();
    await this.news.write(async () => {
      const em = this.em.fork();
      for (const follow of await this.follows.byKeys([...prKeys], em)) {
        const runIds = [...(openers.get(follow.prKey) ?? [])];
        const runs = await this.runDao.pullRequestReceivers(runIds, em);
        if (runs.length === 0) {
          this.news.hold(follow.id, null);
          this.keepAwake(follow.id, null);
          await this.follows.hardDeleteById(follow.id, em);
          continue;
        }
        const [receiver] = (await this.profiles.ownedOf(runs)).filter(
          (run) => run.archivedAt === null && isFollowed(run),
        );
        if (receiver === undefined || receiver.id === follow.runId) {
          continue;
        }
        moved.push({ ...follow });
        this.news.hold(follow.id, null);
        await this.follows.patch(
          follow.id,
          {
            runId: receiver.id,
            phase: follow.phase === 'ended' ? 'ended' : 'watching',
            waitsFor: null,
            needsUser: null,
            delivery: null,
            sendNow: false,
            toldKey: null,
            toldAt: null,
            startFailures: 0,
            flagSeq: null,
            flagKey: null,
            ...(follow.flagSeq === null ? {} : { unattendedKey: null }),
            nextReadAt: iso(Date.now()),
          },
          em,
        );
      }
    });
    for (const follow of moved) {
      await this.news.lowerFlag(follow);
    }
    await this.news.announceAll(moved.map((follow) => follow.prKey));
  }

  async list(runId: string): Promise<PullRequestFollowView[]> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    return this.news.viewsOf(run);
  }

  /** The general switch, pushed by Electron main at every start and change. */
  async setConfig(config: PullRequestFixConfig): Promise<void> {
    const before = this.news.fixConfig();
    this.news.setFixConfig(config);
    await this.settleAll();
    if (before !== null && JSON.stringify(before) !== JSON.stringify(config)) {
      const open = await this.follows.listOpen();
      await this.news.announceAll(open.map((follow) => follow.prKey));
    }
  }

  /** After a general switch moved, here or on the Mac a chat is from. */
  private async settleAll(): Promise<void> {
    await this.settleSwitches(
      () => true,
      (follow) => {
        const offSince = this.news.fixConfigOf(follow.runId)?.offSince ?? null;
        return (
          offSince !== null &&
          Date.parse(offSince) > Date.parse(follow.personAt ?? follow.openedAt)
        );
      },
    );
  }

  async setFix(
    runId: string,
    url: string,
    on: boolean,
  ): Promise<PullRequestFollowView[]> {
    const follow = await this.recordOf(runId, url);
    await this.news.write(() =>
      this.follows.patch(follow.id, {
        fix: on ? 'on' : 'off',
        fixAt: iso(Date.now()),
      }),
    );
    await this.settleSwitches(
      (other) => other.id === follow.id,
      () => on,
    );
    await this.news.announceAll([follow.prKey]);
    return this.list(runId);
  }

  async setChatFix(
    runId: string,
    on: boolean,
  ): Promise<{ fix: RunPullRequestFix; follows: PullRequestFollowView[] }> {
    await this.openRun(runId);
    await this.runDao.updateWithoutActivity(
      runId,
      { pullRequestFix: on ? 'on' : 'off', pullRequestFixAt: iso(Date.now()) },
      this.em.fork(),
    );
    const run = await this.openRun(runId);
    if (on) {
      await this.news.write(() => this.ensureAll(run));
    }
    await this.settleSwitches(
      (follow) => follow.runId === runId,
      () => on,
    );
    await this.news.announce(runId);
    return {
      fix: this.news.chatFix(run),
      follows: await this.news.viewsOf(run),
    };
  }

  /**
   * After a switch moved: news a pull request no longer gets is taken back and
   * geniro's flag about it comes down; one switched on starts over at once.
   */
  private async settleSwitches(
    of: (follow: PullRequestFollow) => boolean,
    startsOver: (follow: PullRequestFollow) => boolean,
  ): Promise<void> {
    const lowered: PullRequestFollow[] = [];
    await this.news.write(async () => {
      const em = this.em.fork();
      const open = (await this.follows.listOpen(em)).filter(of);
      const runs = new Map(
        (
          await this.runDao.pullRequestReceivers(
            [...new Set(open.map((follow) => follow.runId))],
            em,
          )
        ).map((run) => [run.id, run]),
      );
      const now = iso(Date.now());
      for (const follow of open) {
        const run = runs.get(follow.runId);
        if (run === undefined) {
          continue;
        }
        const on = this.news.fixOf(follow, run).on;
        if (on && !startsOver(follow)) {
          continue;
        }
        if (!on && follow.sendNow) {
          continue;
        }
        const told =
          follow.phase === 'told' && !this.freeSince.has(follow.runId);
        lowered.push({ ...follow });
        if (!on) {
          this.news.hold(follow.id, null);
          this.keepAwake(follow.id, null);
        }
        await this.follows.patch(
          follow.id,
          {
            ...(told ? {} : { phase: 'watching', delivery: null }),
            waitsFor: on || follow.problem === null ? null : 'off',
            needsUser: null,
            flagSeq: null,
            flagKey: null,
            ...(on ? { ...PERSON_ACTED, personAt: now, nextReadAt: now } : {}),
          },
          em,
        );
      }
    });
    for (const follow of lowered) {
      await this.news.lowerFlag(follow);
    }
  }

  /** The user's Send to agent or Try again: past the switches, a stop and the count, once. */
  async send(runId: string, url: string): Promise<PullRequestFollowView[]> {
    const follow = await this.recordOf(runId, url);
    const now = iso(Date.now());
    await this.news.write(() =>
      this.follows.patch(follow.id, {
        ...PERSON_ACTED,
        personAt: now,
        sendNow: true,
        nextReadAt: now,
        waitsFor: null,
        needsUser: null,
        flagSeq: null,
        flagKey: null,
        ...(follow.phase === 'needs_user' ? { phase: 'watching' } : {}),
      }),
    );
    await this.news.lowerFlag(follow);
    await this.news.announceAll([follow.prKey]);
    return this.list(runId);
  }

  /**
   * The user merged one of the thread's pull requests: its thread says so, no
   * turn opens for it, and nothing about it is followed any longer.
   */
  async merged({
    runId,
    url,
    how,
    base,
    skippedReview,
  }: MergedPullRequest): Promise<void> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    this.profiles.assertOwns(run);
    const ref = parsePullRequestUrl(url);
    const prKey = ref === null ? null : pullRequestOutcomeKey(ref);
    if (ref === null || prKey === null || !prKeysOf(run).includes(prKey)) {
      throw new NotFoundException(
        'PULL_REQUEST_NOT_FOUND',
        'this thread did not open that pull request',
      );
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
        memberId: null,
        seq: await this.seqs.reserve(runId),
        kind: 'system',
        role: null,
        payload: pullRequestMergedRow({
          label: pullRequestLabel(ref),
          url: ref.url,
          how,
          base,
          skippedReview,
        }),
      },
    );
    this.mergedPrKeys.add(prKey);
    this.bus.publishRunStatus({ runId, status: null, pullRequestMerged: url });
    const ended = await this.news.write(async () => {
      const [follow] = await this.follows.byKeys([prKey]);
      if (follow === undefined || follow.phase === 'ended') {
        return null;
      }
      this.news.hold(follow.id, null);
      this.keepAwake(follow.id, null);
      await this.follows.patch(follow.id, {
        ...ENDED_FOLLOW,
        toldNames: null,
        delivery: null,
        flagSeq: null,
        flagKey: null,
        nextReadAt: null,
      });
      return follow;
    });
    if (ended !== null) {
      await this.news.lowerFlag(ended);
      await this.news.announceAll([prKey]);
    }
  }

  private async openRun(runId: string): Promise<Run> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    if (run.archivedAt !== null) {
      throw new ConflictException(
        'RUN_ARCHIVED',
        'this thread is archived — unarchive it first',
      );
    }
    this.profiles.assertOwns(run);
    return run;
  }

  /** The record of a pull request this thread opened, made on the first press for an old one. */
  private async recordOf(
    runId: string,
    url: string,
  ): Promise<PullRequestFollow> {
    const run = await this.openRun(runId);
    const ref = parsePullRequestUrl(url);
    const prKey = ref === null ? null : pullRequestOutcomeKey(ref);
    const follow = (await this.news.write(() => this.ensureAll(run))).find(
      (candidate) => candidate.prKey === prKey,
    );
    if (follow === undefined) {
      throw new NotFoundException(
        'PULL_REQUEST_NOT_FOUND',
        'this thread did not open that pull request',
      );
    }
    if (follow.phase === 'ended') {
      throw new ConflictException(
        'PULL_REQUEST_ENDED',
        'that pull request is merged, closed or not yours',
      );
    }
    return follow;
  }
}

/** Chats and team runs the user works in; a page's own chat and the manager's are not. */
function isFollowed(
  run: Parameters<typeof isMessageableThread>[0] & Pick<Run, 'commandCenter'>,
): boolean {
  return isMessageableThread(run) && run.commandCenter !== true;
}

function stateOf(follow: PullRequestFollow): FollowState {
  return { ...follow, toldNames: toldNamesOf(follow) };
}

/** A pull request as Electron main asks its host about it. */
function wireRefOf(ref: PullRequestRef) {
  return {
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    url: ref.url,
    ...storedRefFields(ref),
  };
}

const CALLS: Record<
  PullRequestNeedsUser,
  (trouble: string, label: string) => string
> = {
  tries: (trouble, label) =>
    `${trouble} on ${label} after ${PULL_REQUEST_MAX_TRIES} tries. Look at it, or press Try again.`,
  no_push: (trouble, label) =>
    `${trouble} on ${label}, and the agent finished without a push. Look at it, or press Try again.`,
  unattended: (trouble, label) =>
    `${trouble} on ${label}. Geniro stopped fixing it after 7 days without you.`,
  folder: (trouble, label) =>
    `${trouble} on ${label}, and this thread's folder is gone, so its agent cannot fix it.`,
  start_failed: (trouble, label) =>
    `${trouble} on ${label}, and the agent could not be started. Press Try again.`,
};

function callSentence(
  follow: PullRequestFollow,
  why: PullRequestNeedsUser,
): string {
  const ref = parsePullRequestUrl(follow.url);
  const still = why === 'tries' || why === 'no_push';
  const trouble =
    follow.problem === 'conflict'
      ? still
        ? 'The conflict is still there'
        : 'There is a conflict'
      : still
        ? 'CI still fails'
        : 'CI failed';
  return CALLS[why](trouble, ref === null ? follow.url : pullRequestLabel(ref));
}
