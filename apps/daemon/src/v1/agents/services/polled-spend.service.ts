import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';

import { environment } from '../../../environments';
import { isMachineRun } from '../../machines/utils/machine-location';
import type { NodeState } from '../../runs/entity/node-state.entity';
import type { Run } from '../../runs/entity/run.entity';
import type { AgentKind } from '../../runs/runs.types';
import {
  ACCOUNT_SIGNED_OUT,
  type AccountSpendEvent,
  type AccountSpendReply,
} from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import { ItemDao } from '../dao/item.dao';
import { NodeStateDao } from '../dao/node-state.dao';
import { RunDao } from '../dao/run.dao';
import { eventLoopSlicer, yieldToEventLoop } from '../utils/event-loop-slices';
import { idBatches } from '../utils/id-batches';
import { readNodeSessions } from '../utils/node-sessions';
import { effectiveAccountDir } from '../utils/plan-limits-ledger';
import { pollsSpendFor } from '../utils/polled-spend';
import {
  type ConversationSpend,
  DEFAULT_ACCOUNT,
  heldAnyEvent,
  ledgerTotals,
  type PolledSpendLedger,
  readPolledSpendLedger,
  recordedAccounts,
  unpricedConversation,
  withAccountEvents,
  withAccounts,
  writePolledSpendLedger,
} from '../utils/polled-spend-ledger';
import {
  snapshotNodeConfigDirs,
  snapshotNodePoolProfiles,
  snapshotPoolKinds,
  type SnapshotPoolProfile,
} from '../utils/snapshot-config-dirs';
import { AgentAdapterRegistry } from './agent-adapter.registry';
import { AgentEventBus } from './agent-events.bus';
import { ConfigDirPinService } from './config-dir-pin.service';
import { ItemSeqAllocator } from './item-seq.allocator';

/**
 * The floor on how often this service asks an account, whatever asks it to.
 *
 * This is the whole cadence design and it is deliberate: a per-message or
 * per-thread fetch would put one request on a vendor's server for every turn
 * every user of this app runs — and an account endpoint answers for the whole
 * ACCOUNT over a date range, so ONE call already covers every conversation
 * geniro holds. Cursor's own guidance for the documented sibling of its
 * endpoint is to poll at most hourly; ten minutes is well inside that while
 * still feeling live to somebody watching a thread's price settle.
 */
const MIN_POLL_INTERVAL_MS = 10 * 60_000;

/**
 * The lowest ambient floor a stand may set (`GENIRO_SPEND_POLL_FLOOR_MS`), so a
 * typo cannot turn every thread read into a request to the vendor.
 */
const MIN_STAND_POLL_FLOOR_MS = 5_000;

interface PolledSpendServiceOptions {
  /**
   * The ambient floor in place of {@link MIN_POLL_INTERVAL_MS}; null keeps it.
   * Defaults to `environment.spendPollFloorMs`, which the UI never sets.
   */
  pollFloorMs?: number | null;
}

/**
 * The floor while a polled conversation is actually PRODUCING.
 *
 * Ten minutes is right for an ambient trigger — somebody opened a thread, so
 * its figure may as well be current. It is wrong for the thread being watched:
 * an account bills per REQUEST rather than at a turn's end, so the figure moves
 * while a turn is in flight.
 *
 * Bounded by the work rather than by a timer: the tick comes from items a
 * polled conversation persisted, so an idle machine polls nothing and a user
 * of self-pricing CLIs only polls nothing ever.
 */
const LIVE_POLL_INTERVAL_MS = 60_000;

/**
 * How long an event stays open to revision before its charge is taken as final.
 *
 * A vendor lists a long request early and raises its charge as it runs, so an
 * event is re-read by every poll for this long after its date. A day is far
 * past any single request, and it is also what a steady-state poll reads: the
 * window starts at the oldest open event, which is never older than this.
 */
const SETTLE_AFTER_MS = 24 * 60 * 60_000;

/**
 * How far back the account can be asked at all. Cursor's own dashboard offers
 * thirty days, and a first pricing of a conversation older than that has
 * nothing more to find.
 */
const ACCOUNT_LOOKBACK_MS = 30 * 24 * 60 * 60_000;

/** How far before the last pooled-run read a later one starts, for a run whose copy was written just after its row. */
const POOLED_RESCAN_MARGIN_MS = 10 * 60_000;

/** Seqs of one run read per `call_result` statement; the event loop turns between them. */
const CALL_SESSION_WINDOW_SEQS = 2_000;

/**
 * How far before its member was created a never-priced conversation's events
 * may begin. A conversation geniro holds starts with a member of geniro's, so
 * pricing it from there — not from the account's thirty days — keeps a new
 * conversation from turning the next poll into a month-long walk; the slack
 * covers a clock or a write that lagged the request.
 */
const NODE_START_SLACK_MS = 60 * 60_000;

/**
 * The columns a poll reads of a run. It writes runs only through
 * `nativeUpdate`, so the rows are read-only projections and stay out of the
 * identity map. The team copy is left out: it runs to hundreds of KB a run and
 * is read once per run ({@link PolledSpendService.profilesOf}).
 */
const RUN_READ = {
  fields: [
    'id',
    'agentKind',
    'configDir',
    'cwd',
    'location',
    'polledCostCents',
    'polledCostEvents',
    'polledSpendBuckets',
  ],
  disableIdentityMap: true,
} as const;

/**
 * A run as a poll holds it. Typed to the projection, so reading a column
 * {@link RUN_READ} leaves out is a compile error rather than an `undefined`.
 */
type PolledRun = Pick<Run, (typeof RUN_READ)['fields'][number]>;

/** Team copies per {@link PolledSpendService.profilesOf} statement. */
const TEAM_COPIES_PER_READ = 20;

/** What a run's team copy says about the profiles its members ran under. */
interface RunProfiles {
  pools: ReadonlyMap<string, readonly (SnapshotPoolProfile | null)[]>;
  dirs: ReadonlyMap<string, string>;
}

const NO_PROFILES: RunProfiles = { pools: new Map(), dirs: new Map() };

/**
 * A set of accounts, each the canonical config directory it logs in from
 * ({@link DEFAULT_ACCOUNT} for the CLI's default login) — the form
 * `ConversationSpend.accounts` stores.
 */
type Accounts = ReadonlySet<string>;

/** One member whose conversations a poll prices, and everything they are. */
interface NodeTarget {
  run: PolledRun;
  state: NodeState;
  /** Its ledger as stored, before this poll. */
  stored: PolledSpendLedger;
  /** Each conversation it is answerable for, with its ledger entry so far. */
  conversations: Map<string, ConversationSpend>;
  /**
   * The accounts the member runs under NOW. A pooled member's sessions name
   * no pool member, so a pool's are all of them.
   */
  accounts: Accounts;
}

interface AccountAsk {
  startMs: number;
  conversations: Set<string>;
}

/**
 * What each conversation of a POLLED-spend CLI has cost — a CLI whose turns
 * carry no price (`AdapterConfig.usage.polledSpend`) — fetched in one batched
 * poll per CLI through that adapter's own `fetchAccountSpend`, and written onto
 * the members and runs holding those conversations.
 *
 * Every fact about HOW an account is asked lives in the adapter; this service
 * owns only the cadence, the ledgers and the writes. Four properties shape it:
 *
 * - It is **batched and floored**, on TWO floors — {@link MIN_POLL_INTERVAL_MS}
 *   for an ambient caller and {@link LIVE_POLL_INTERVAL_MS} while a polled
 *   conversation is producing items — and never runs two polls at once, so
 *   there is no per-thread or per-message request anywhere.
 * - It asks **each account apart**: a profile (`configDir`) is its own account,
 *   and an account lists only its own conversations, so every conversation is
 *   asked of the account of the profile it ran under — one request per account.
 * - It **fails closed and silent**: an adapter that cannot read an account
 *   answers null, which ends as "no cost reported" for that account's
 *   conversations alone. A missing price is never an error strip.
 * - It **re-reads rather than accumulates**: each member keeps a per-event ledger
 *   (`NodeState.polledSpend`) and every poll REPLACES the events it reads, so a
 *   charge the vendor raised after first listing it is followed rather than
 *   frozen; only events older than {@link SETTLE_AFTER_MS} are folded into a
 *   settled sum.
 * - It prices **every conversation a member is answerable for**: the sessions it
 *   ran in, the conversations callers held with it (from its `call_result`
 *   rows, which outlive the session history on runs older than that column),
 *   and every delegate those spawned (`AgentAdapter.spawnedConversations`) —
 *   the account bills each of them separately, and a delegate's charges were
 *   most of what a real account spent.
 */
@Injectable()
export class PolledSpendService implements OnModuleInit {
  private readonly logger = new Logger(PolledSpendService.name);

  /** When the last poll ATTEMPT started — the floor is on attempts, not wins. */
  private lastAttemptAtMs = 0;
  /** An ambient caller's floor: {@link MIN_POLL_INTERVAL_MS}, or a stand's own. */
  private readonly ambientFloorMs: number;
  /** The poll in flight, so concurrent callers join it rather than duplicate it. */
  private inFlight: Promise<void> | null = null;
  /**
   * Which rows belong to a polled CLI, keyed `<runId>\0<nodeId>`, so the live
   * tick costs one indexed read per row and not one per item. A run's (and a
   * member's) agent never changes once known, so an entry never goes stale; it
   * is dropped with its run.
   */
  private readonly polledRows = new Map<string, boolean>();
  /**
   * Each run's members' profiles, parsed from its team copy once: the copy is
   * frozen once written, so only a run that has none yet is read again.
   */
  private readonly profilesByRun = new Map<string, RunProfiles>();
  /**
   * Per CLI, the runs whose team copy pools a member of it, and the instant
   * that list was read from. A run's copy is frozen as it is created, so after
   * the first read only runs created since (less {@link POOLED_RESCAN_MARGIN_MS})
   * are matched against their copies — plus the team runs that had no copy
   * at the first read, which an older run gets only when it is next read.
   */
  /**
   * Per run, the callee conversations its `call_result` rows name, read only
   * past what is held: a poll visits every run of the CLI, and a reply row's
   * text is never needed.
   */
  private readonly callSessions = new Map<
    string,
    { through: number; pairs: { calleeMemberId: string; sessionId: string }[] }
  >();
  /** Moves on every run deletion: a read that spans one keeps nothing it read. */
  private deletionEpoch = 0;
  private readonly pooledRuns = new Map<
    AgentKind,
    { ids: Set<string>; readAt: number; uncopied: Set<string> }
  >();

  constructor(
    private readonly runDao: RunDao,
    private readonly nodeStates: NodeStateDao,
    private readonly em: EntityManager,
    private readonly bus: AgentEventBus,
    private readonly adapters: AgentAdapterRegistry,
    private readonly itemDao: ItemDao,
    private readonly seqs: ItemSeqAllocator,
    private readonly configDirPins: ConfigDirPinService,
    @Optional() options?: PolledSpendServiceOptions,
  ) {
    const floorMs =
      options?.pollFloorMs === undefined
        ? environment.spendPollFloorMs
        : options.pollFloorMs;
    this.ambientFloorMs =
      floorMs === null
        ? MIN_POLL_INTERVAL_MS
        : Math.max(MIN_STAND_POLL_FLOOR_MS, floorMs);
  }

  /**
   * Follow the work, which is the only thing that moves these figures — every
   * item rather than the turn-ending ones, since an account bills per request
   * and a long turn accrues cost throughout. A bus subscriber, so no turn path
   * has to remember to call this.
   */
  onModuleInit(): void {
    this.bus.all().subscribe((event) => {
      void this.noteItem(event.runId, event.item.memberId);
    });
    this.bus.allDeleted().subscribe((runId) => {
      this.deletionEpoch += 1;
      this.profilesByRun.delete(runId);
      this.callSessions.delete(runId);
      for (const pooled of this.pooledRuns.values()) {
        pooled.ids.delete(runId);
        pooled.uncopied.delete(runId);
      }
      const prefix = `${runId}\u0000`;
      for (const key of [...this.polledRows.keys()]) {
        if (key.startsWith(prefix)) {
          this.polledRows.delete(key);
        }
      }
    });
  }

  /** Whether a CLI's money is polled from its account rather than read off a turn. */
  pollsSpend(agentKind: string | null): boolean {
    return pollsSpendFor(this.adapters.all(), agentKind);
  }

  /**
   * Whether a run holds any polled conversation — the chat's own agent, or a
   * polled-CLI member in a team. What a readout asks before it nudges a poll.
   */
  async runHoldsPolledSpend(
    runId: string,
    agentKind: string | null,
  ): Promise<boolean> {
    if (this.pollsSpend(agentKind)) {
      return true;
    }
    try {
      const states = await this.nodeStates.listByRun(runId, this.em.fork());
      if (
        states.some(
          (state) =>
            this.pollsSpend(state.agentKind) ||
            (state.polledSpend ?? null) !== null,
        )
      ) {
        return true;
      }
      // A pooled member is stamped with pool member 1 while one of its other ones
      // may be the polled one.
      const run = await this.runDao.getById(runId, this.em.fork());
      return [...snapshotPoolKinds(run?.teamSnapshot ?? null).values()].some(
        (kinds) => kinds.some((kind) => this.pollsSpend(kind)),
      );
    } catch {
      return false;
    }
  }

  /**
   * Bring every polled conversation's cost up to date, if enough time has
   * passed. `force` is for the one caller that is a deliberate user action (a
   * Stats refresh), and even that cannot start a second concurrent poll.
   */
  async refresh(force = false): Promise<void> {
    return this.refreshWithin(force ? 0 : this.ambientFloorMs);
  }

  private async noteItem(
    runId: string,
    memberId: string | null,
  ): Promise<void> {
    if (Date.now() - this.lastAttemptAtMs < LIVE_POLL_INTERVAL_MS) {
      return;
    }
    if (!(await this.isPolledRow(runId, memberId))) {
      return;
    }
    await this.refreshWithin(LIVE_POLL_INTERVAL_MS);
  }

  /**
   * Whether a row came from a polled CLI — the run's own agent for a chat, the
   * NODE's for a team, whose run names no agent because its agents are per
   * member.
   */
  private async isPolledRow(
    runId: string,
    memberId: string | null,
  ): Promise<boolean> {
    const key = `${runId}\u0000${memberId ?? ''}`;
    const known = this.polledRows.get(key);
    if (known !== undefined) {
      return known;
    }
    try {
      const em = this.em.fork();
      const run = await this.runDao.getById(runId, em);
      // A run that could not be read is NOT filed: the next item asks again,
      // where caching the miss would exempt that conversation for good.
      if (run === null) {
        return false;
      }
      if (run.teamId === null || memberId === null) {
        const polled = this.pollsSpend(run.agentKind);
        this.polledRows.set(key, polled);
        return polled;
      }
      // A pooled member's row is stamped with pool member 1, while its calls may
      // run on a polled member — the pool, fixed for the run, says so.
      if (
        (snapshotPoolKinds(run.teamSnapshot).get(memberId) ?? []).some((kind) =>
          this.pollsSpend(kind),
        )
      ) {
        this.polledRows.set(key, true);
        return true;
      }
      const state = await this.nodeStates.getByRunNode(runId, memberId, em);
      const kind = state?.agentKind ?? null;
      // Filed only once the member KNOWS its agent: a pending member's row carries
      // none yet, and filing that as "not polled" would exempt it for good.
      if (kind !== null) {
        this.polledRows.set(key, this.pollsSpend(kind));
      }
      return this.pollsSpend(kind);
    } catch {
      return false;
    }
  }

  /** The one gate: a floor on attempts, and never two polls at once. */
  private async refreshWithin(floorMs: number): Promise<void> {
    const now = Date.now();
    if (now - this.lastAttemptAtMs < floorMs) {
      return;
    }
    if (this.inFlight) {
      return this.inFlight;
    }
    this.lastAttemptAtMs = now;
    const pending = this.poll(now).finally(() => {
      this.inFlight = null;
    });
    this.inFlight = pending;
    return pending;
  }

  private async poll(now: number): Promise<void> {
    for (const [kind, adapter] of this.adapters.all()) {
      if (!adapter.getConfig().usage.polledSpend) {
        continue;
      }
      await this.pollOne(kind, adapter, now);
    }
  }

  private async pollOne(
    kind: AgentKind,
    adapter: AgentAdapter,
    now: number,
  ): Promise<void> {
    try {
      const em = this.em.fork();
      // Ask nothing at all unless this machine holds a conversation of this
      // CLI: a user who never ran it must never see its credential prompt, and
      // an account with no runs here has nothing to attribute.
      const targets = await this.targetsFor(kind, adapter, em);
      const asks = new Map<string, AccountAsk>();
      for (const target of targets.values()) {
        for (const [conversationId, spend] of target.conversations) {
          for (const account of recordedAccounts(spend)) {
            const ask = asks.get(account) ?? {
              startMs: now,
              conversations: new Set<string>(),
            };
            ask.startMs = Math.min(ask.startMs, spend.settledThroughMs);
            ask.conversations.add(conversationId);
            asks.set(account, ask);
          }
        }
      }
      if (asks.size === 0) {
        return;
      }
      const byConversation = new Map<string, AccountSpendEvent[]>();
      const readWhole = new Set<string>();
      const signedOut = new Set<string>();
      for (const [account, ask] of asks) {
        const reply = await this.askAccount(kind, adapter, account, ask, now);
        if (reply === ACCOUNT_SIGNED_OUT) {
          signedOut.add(account);
          continue;
        }
        if (reply === null) {
          continue;
        }
        if (reply.complete) {
          readWhole.add(account);
        }
        for (const event of reply.events) {
          const list = byConversation.get(event.conversationId) ?? [];
          list.push(event);
          byConversation.set(event.conversationId, list);
        }
      }
      if (readWhole.size === 0 && byConversation.size === 0) {
        return;
      }
      // A conversation settles only once every account it was asked of was
      // read whole — an account that failed may still hold charges inside the
      // window, and settling past them would lose them — or has no login to
      // read it with, which no later poll can read either, as long as one of
      // its accounts WAS read: alone, a signed-out account settles nothing.
      await this.writeSpend(
        targets,
        byConversation,
        (accounts) =>
          accounts.some((account) => readWhole.has(account)) &&
          accounts.every(
            (account) => readWhole.has(account) || signedOut.has(account),
          )
            ? now - SETTLE_AFTER_MS
            : null,
        em,
        now,
      );
    } catch (error) {
      // Swallowed on the `pull-requests` rule: a thread missing its price is a
      // far smaller cost than a listing or a settle failing over a readout.
      this.logger.warn(
        `could not refresh ${kind} account usage: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** One account's read, a throw answered as "no cost reported" for it alone. */
  private async askAccount(
    kind: AgentKind,
    adapter: AgentAdapter,
    account: string,
    ask: AccountAsk,
    now: number,
  ): Promise<AccountSpendReply | typeof ACCOUNT_SIGNED_OUT | null> {
    try {
      return await adapter.fetchAccountSpend({
        startMs: Math.max(ask.startMs, now - ACCOUNT_LOOKBACK_MS),
        endMs: now,
        conversations: ask.conversations,
        configDir: account === DEFAULT_ACCOUNT ? null : account,
      });
    } catch (error) {
      this.logger.warn(
        `could not refresh ${kind} account usage: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private async callSessionsOf(
    runId: string,
    em: EntityManager,
  ): Promise<readonly { calleeMemberId: string; sessionId: string }[]> {
    const deletionEpoch = this.deletionEpoch;
    const kept = this.callSessions.get(runId);
    const held = {
      through: kept?.through ?? -1,
      pairs: [...(kept?.pairs ?? [])],
    };
    const through = this.seqs.writtenThrough(
      runId,
      await this.itemDao.maxSeq(runId, em),
    );
    for (let from = held.through; from < through;) {
      const to = Math.min(from + CALL_SESSION_WINDOW_SEQS, through);
      for (const row of await this.itemDao.callResultSessions(
        runId,
        from,
        to,
        em,
      )) {
        if (
          row.calleeMemberId !== null &&
          row.sessionId !== null &&
          row.sessionId !== ''
        ) {
          held.pairs.push({
            calleeMemberId: row.calleeMemberId,
            sessionId: row.sessionId,
          });
        }
      }
      from = to;
      held.through = to;
      if (from < through) {
        await yieldToEventLoop();
      }
    }
    if (this.deletionEpoch === deletionEpoch) {
      this.callSessions.set(runId, held);
    }
    return held.pairs;
  }

  private async pooledRunIds(
    kind: AgentKind,
    em: EntityManager,
  ): Promise<ReadonlySet<string>> {
    const needle = `"agent":"${kind}"`;
    const readAt = Date.now();
    const known = this.pooledRuns.get(kind);
    if (known === undefined) {
      const ids = new Set(
        await this.runDao.idsWithTeamSnapshotMentioning(needle, null, em),
      );
      const uncopied = new Set<string>();
      for (const row of await this.runDao.getAll(
        { teamId: { $ne: null }, teamSnapshot: null },
        { fields: ['id'], disableIdentityMap: true },
        em,
      )) {
        uncopied.add(row.id);
      }
      this.pooledRuns.set(kind, { ids, readAt, uncopied });
      return ids;
    }
    for (const id of await this.runDao.idsWithTeamSnapshotMentioning(
      needle,
      new Date(known.readAt - POOLED_RESCAN_MARGIN_MS),
      em,
    )) {
      known.ids.add(id);
    }
    if (known.uncopied.size > 0) {
      for (const row of await this.runDao.getAll(
        { id: { $in: [...known.uncopied] }, teamSnapshot: { $ne: null } },
        { fields: ['id', 'teamSnapshot'], disableIdentityMap: true },
        em,
      )) {
        known.uncopied.delete(row.id);
        if (row.teamSnapshot?.includes(needle)) {
          known.ids.add(row.id);
        }
      }
    }
    known.readAt = readAt;
    return known.ids;
  }

  /** {@link profilesByRun} for these runs, reading the team copies not parsed yet. */
  private async profilesOf(
    runIds: readonly string[],
    em: EntityManager,
  ): Promise<Map<string, RunProfiles>> {
    const missing = runIds.filter((id) => !this.profilesByRun.has(id));
    const parsed = new Map<string, RunProfiles>();
    const slice = eventLoopSlicer();
    for (const batch of idBatches(missing, TEAM_COPIES_PER_READ)) {
      for (const row of await this.runDao.getAll(
        { id: { $in: batch } },
        { fields: ['id', 'teamSnapshot'], disableIdentityMap: true },
        em,
      )) {
        const profiles: RunProfiles = {
          pools: snapshotNodePoolProfiles(row.teamSnapshot),
          dirs: snapshotNodeConfigDirs(row.teamSnapshot),
        };
        parsed.set(row.id, profiles);
        if (row.teamSnapshot !== null) {
          this.profilesByRun.set(row.id, profiles);
        }
      }
      await slice();
    }
    return new Map(
      runIds.map((id) => [
        id,
        this.profilesByRun.get(id) ?? parsed.get(id) ?? NO_PROFILES,
      ]),
    );
  }

  /**
   * The accounts one member's conversations may be billed to — a chat's own
   * profile, a team member's from the run's team copy, every pool member of
   * this CLI's for a pooled member — each as `effectiveAccountDir` reads it,
   * the folder's pin first.
   */
  private accountsOf(
    kind: AgentKind,
    row: PolledRun,
    state: NodeState,
    profiles: RunProfiles,
  ): Accounts {
    const pinned = this.configDirPins.forRun(kind, row.cwd)?.effective ?? null;
    return new Set(
      this.profileDirsOf(kind, row, state, profiles).map(
        (raw) =>
          effectiveAccountDir(raw?.trim() || null, pinned, row.cwd) ??
          DEFAULT_ACCOUNT,
      ),
    );
  }

  private profileDirsOf(
    kind: AgentKind,
    row: PolledRun,
    state: NodeState,
    profiles: RunProfiles,
  ): (string | null)[] {
    if (row.agentKind === kind) {
      return [row.configDir];
    }
    const pool = profiles.pools.get(state.memberId);
    if (pool === undefined) {
      return [profiles.dirs.get(state.memberId) ?? null];
    }
    const dirs = pool.flatMap((profile) =>
      profile?.agentKind === kind ? [profile.configDir] : [],
    );
    return dirs.length === 0 ? [null] : dirs;
  }

  /**
   * Every member holding a conversation of this CLI, keyed `<runId>\0<nodeId>`,
   * with each conversation it is answerable for.
   *
   * Runs whose OWN agent is this CLI (a 1:1 chat) PLUS runs merely holding a
   * member that ran on it — every team routing work to it, whose run row
   * names no agent at all. A conversation is claimed by ONE member, first come:
   * the sessions members ran in, then the conversations callers held with them,
   * then the delegates any of those spawned — so no charge is counted twice.
   */
  private async targetsFor(
    kind: AgentKind,
    adapter: AgentAdapter,
    em: EntityManager,
  ): Promise<Map<string, NodeTarget>> {
    const targets = new Map<string, NodeTarget>();
    const claimed = new Set<string>();
    const runIds = new Set(await this.nodeStates.runIdsForAgent(kind, em));
    // A pooled member's stamp is pool member 1's, so a run whose pool holds this CLI
    // is a candidate whatever it is stamped.
    for (const id of await this.pooledRunIds(kind, em)) {
      runIds.add(id);
    }
    const runs = await this.runDao.getAll({ agentKind: kind }, RUN_READ, em);
    for (const row of runs) {
      runIds.delete(row.id);
    }
    const withNodes =
      runIds.size === 0
        ? []
        : await this.runDao.getAll({ id: { $in: [...runIds] } }, RUN_READ, em);
    const calls: { target: NodeTarget; sessionId: string }[] = [];
    const rows = [...runs, ...withNodes].filter((row) => !isMachineRun(row));
    const profiles = await this.profilesOf(
      rows.map((row) => row.id),
      em,
    );
    const slice = eventLoopSlicer();
    for (const row of rows) {
      await slice();
      const byNode = new Map<string, NodeTarget>();
      const runProfiles = profiles.get(row.id) ?? NO_PROFILES;
      for (const state of await this.nodeStates.listByRun(row.id, em)) {
        // A pooled member is this CLI's when any of its pool members is.
        const runsOnIt =
          row.agentKind === kind ||
          state.agentKind === kind ||
          (runProfiles.pools.get(state.memberId) ?? []).some(
            (profile) => profile?.agentKind === kind,
          );
        if (!runsOnIt && (state.polledSpend ?? null) === null) {
          continue;
        }
        const target: NodeTarget = {
          run: row,
          state,
          stored: readPolledSpendLedger(state.polledSpend),
          conversations: new Map(),
          accounts: this.accountsOf(kind, row, state, runProfiles),
        };
        targets.set(`${row.id}\u0000${state.memberId}`, target);
        // A member on another CLI holds session ids from THAT CLI's store,
        // which this account has never heard of — never offered. One that moved
        // off this CLI still answers for the conversations its ledger holds.
        if (!runsOnIt) {
          continue;
        }
        byNode.set(state.memberId, target);
        // EVERY conversation the member held, not only the one it would resume:
        // each call to a member is a conversation of its own and a compaction
        // replaces one, while `agentSessionId` is overwritten by every turn.
        const sessions = readNodeSessions(state.sessionIds);
        if (state.agentSessionId !== null && state.agentSessionId !== '') {
          sessions.push(state.agentSessionId);
        }
        for (const sessionId of sessions) {
          this.claim(target, sessionId, claimed);
        }
      }
      if (byNode.size === 0) {
        continue;
      }
      // The conversations callers held with a member, as its `call_result` rows
      // record them — the only record on a run older than the session history.
      for (const pair of await this.callSessionsOf(row.id, em)) {
        const target = byNode.get(pair.calleeMemberId);
        if (target !== undefined) {
          calls.push({ target, sessionId: pair.sessionId });
        }
      }
    }
    for (const { target, sessionId } of calls) {
      this.claim(target, sessionId, claimed);
    }
    // The delegates every claimed conversation launched, billed under their
    // own ids — attributed to the member whose conversation launched them.
    const parents = new Map<string, NodeTarget>();
    for (const target of targets.values()) {
      for (const conversationId of target.conversations.keys()) {
        parents.set(conversationId, target);
      }
    }
    const spawned = await adapter.spawnedConversations([...parents.keys()]);
    for (const [parent, children] of spawned) {
      const target = parents.get(parent);
      if (target === undefined) {
        continue;
      }
      // A delegate cannot be billed before the conversation that launched it
      // was last open, so it starts there rather than at the member's birth —
      // which, on a chat weeks old, would make every new delegate a walk
      // through weeks of the account — and is billed to the accounts that
      // conversation was asked of.
      const spend = target.conversations.get(parent);
      const from =
        spend === undefined
          ? undefined
          : {
              ms: spend.settledThroughMs,
              accounts: new Set(recordedAccounts(spend)),
              parent,
            };
      for (const child of children) {
        this.claim(target, child, claimed, from);
      }
    }
    // A delegate is found through its parent's store, which ages out of the
    // scan or can be cleaned away; what it was billed stays on its member.
    for (const target of targets.values()) {
      for (const [conversationId, spend] of target.stored) {
        if (!claimed.has(conversationId)) {
          claimed.add(conversationId);
          this.file(
            target,
            conversationId,
            spend,
            new Set(recordedAccounts(spend)),
          );
        }
      }
    }
    return targets;
  }

  /**
   * File one conversation under a member, unless another member already has it,
   * with its ledger entry so far and the accounts it is asked of — or, for one
   * never priced, an empty entry starting at `from.ms`, else where the member
   * did, asked of `from.accounts`, else of the member's accounts now.
   *
   * An entry that holds an event stays on the accounts it recorded: its
   * conversation is billed to one of them, wherever the member runs now. One
   * that holds no event and was never asked of an account the member runs
   * under now is asked of both, from the start: its boundary moved past
   * charges nobody read, and the chat may have switched profile since.
   */
  private claim(
    target: NodeTarget,
    conversationId: string,
    claimed: Set<string>,
    from?: { ms: number; accounts: Accounts; parent: string },
  ): void {
    if (claimed.has(conversationId)) {
      return;
    }
    claimed.add(conversationId);
    const startMs =
      from?.ms ?? target.state.createdAt.getTime() - NODE_START_SLACK_MS;
    const current = from?.accounts ?? target.accounts;
    const stored = target.stored.get(conversationId);
    if (stored === undefined) {
      this.file(
        target,
        conversationId,
        unpricedConversation(startMs),
        current,
        from?.parent,
      );
      return;
    }
    const recorded = new Set(recordedAccounts(stored));
    if (
      heldAnyEvent(stored) ||
      [...current].every((account) => recorded.has(account))
    ) {
      this.file(target, conversationId, stored, recorded, from?.parent);
      return;
    }
    this.file(
      target,
      conversationId,
      unpricedConversation(startMs),
      new Set([...recorded, ...current]),
      from?.parent,
    );
  }

  private file(
    target: NodeTarget,
    conversationId: string,
    spend: ConversationSpend,
    accounts: Accounts,
    spawnedBy?: string,
  ): void {
    target.conversations.set(
      conversationId,
      withAccounts(
        spawnedBy === undefined ? spend : { ...spend, spawnedBy },
        accounts,
      ),
    );
  }

  /**
   * Rewrite each member's ledger and total, then each run's total as the sum of
   * its members', and TELL every window what changed.
   *
   * Only a figure that MOVED is written or announced: a poll covers every
   * polled conversation on the machine, and an event per thread every minute
   * saying nothing changed would be noise on the wire. The announce is a
   * `run_status` with `status: null`, since this says what the run has SPENT
   * and nothing about whether it is still going.
   */
  private async writeSpend(
    targets: ReadonlyMap<string, NodeTarget>,
    byConversation: ReadonlyMap<string, readonly AccountSpendEvent[]>,
    settleBeforeMsOf: (accounts: readonly string[]) => number | null,
    em: EntityManager,
    at: number,
  ): Promise<void> {
    const runs = new Map<string, PolledRun>();
    const nodeTotals = new Map<
      string,
      Map<string, { cents: number; events: number }>
    >();
    const runBuckets = new Map<string, Map<string, number>>();
    for (const target of targets.values()) {
      const ledger: PolledSpendLedger = new Map();
      for (const [conversationId, spend] of target.conversations) {
        ledger.set(
          conversationId,
          withAccountEvents(
            spend,
            byConversation.get(conversationId) ?? [],
            settleBeforeMsOf(recordedAccounts(spend)),
          ),
        );
      }
      const totals = ledgerTotals(ledger);
      const serialized = writePolledSpendLedger(ledger);
      const { state, run } = target;
      runs.set(run.id, run);
      const perRun =
        nodeTotals.get(run.id) ??
        new Map<string, { cents: number; events: number }>();
      perRun.set(state.memberId, {
        cents: totals.cents,
        events: totals.events,
      });
      nodeTotals.set(run.id, perRun);
      const buckets = runBuckets.get(run.id) ?? new Map<string, number>();
      for (const [bucket, { cents }] of totals.buckets) {
        buckets.set(bucket, (buckets.get(bucket) ?? 0) + cents);
      }
      runBuckets.set(run.id, buckets);
      if (
        serialized !== state.polledSpend ||
        totals.cents !== (state.polledCostCents ?? 0) ||
        totals.events !== (state.polledCostEvents ?? 0)
      ) {
        await this.nodeStates.writePolledSpend(
          run.id,
          state.memberId,
          { ledger: serialized, cents: totals.cents, events: totals.events },
          em,
        );
      }
    }
    for (const [runId, perNode] of nodeTotals) {
      const run = runs.get(runId);
      if (run === undefined) {
        continue;
      }
      let cents = 0;
      let events = 0;
      for (const totals of perNode.values()) {
        cents += totals.cents;
        events += totals.events;
      }
      const sorted = [...(runBuckets.get(runId) ?? new Map<string, number>())]
        .filter(([, amount]) => amount !== 0)
        .sort(([a], [b]) => a.localeCompare(b));
      const buckets =
        sorted.length === 0 ? null : JSON.stringify(Object.fromEntries(sorted));
      if (
        cents === (run.polledCostCents ?? 0) &&
        events === (run.polledCostEvents ?? 0) &&
        buckets === run.polledSpendBuckets
      ) {
        continue;
      }
      await this.runDao.updateWithoutActivity(
        runId,
        {
          polledCostCents: cents,
          polledCostEvents: events,
          polledSpendBuckets: buckets,
        },
        em,
      );
      run.polledCostCents = cents;
      run.polledCostEvents = events;
      run.polledSpendBuckets = buckets;
      this.bus.publishRunStatus({
        runId,
        status: null,
        spendUpdatedAt: at,
      });
    }
  }
}
