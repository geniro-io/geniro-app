import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';

import { reportBootStep } from '../../../utils/boot-progress';
import { ItemDao } from '../../agents/dao/item.dao';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { HeldWorkService } from '../../agents/services/held-work.service';
import { eventLoopSlicer } from '../../agents/utils/event-loop-slices';
import { pollsSpendFor } from '../../agents/utils/polled-spend';
import { readRunPullRequests } from '../../agents/utils/pull-request-capture';
import {
  reportedModelOf,
  turnMemberOf,
  usageFiguresFrom,
} from '../../agents/utils/usage-figures';
import type { Run } from '../../runs/entity/run.entity';
import type { AgentKind } from '../../runs/runs.types';
import { UsageActivityDao } from '../dao/usage-activity.dao';
import { UsageEventDao } from '../dao/usage-event.dao';
import type { ActivityFact, UsageEventInput } from '../stats.types';
import { pullRequestFact, threadFact } from '../utils/activity-facts';
import {
  POLLED_SPEND_RUN_FIELDS,
  polledAgentKind,
  polledSpendRows,
  type PolledSpendRun,
} from '../utils/polled-spend';
import {
  forTurn,
  type UsageDimensions,
  usageDimensions,
} from '../utils/usage-dimensions';

/**
 * How far before the ledger's newest turn each launch re-reads. See
 * {@link UsageBackfillService.sweepFloor} for why a margin is needed at all.
 */
const SWEEP_OVERLAP_MS = 24 * 60 * 60 * 1_000;

/**
 * Every run column the activity sweep reads, and no others: a run row carries a
 * whole conversation's settings, and the sweep needs its identity, when it was
 * created and the pull requests it recorded. Typed through {@link ActivityRun},
 * so reading one more column without listing it here does not compile.
 */
const ACTIVITY_RUN_FIELDS = [
  'id',
  'createdAt',
  'pullRequests',
] as const satisfies readonly (keyof Run)[];

/** How many recovered turns a first seeding writes between two boot reports. */
const SEEDED_TURNS_PER_REPORT = 500;

/** One pull request a run opened, as its own record names it. */
type OpenedPullRequest = ReturnType<typeof readRunPullRequests>[number];

type ActivityRun = Pick<Run, (typeof ACTIVITY_RUN_FIELDS)[number]>;

/**
 * Seeds the usage ledger from transcript rows that were written before it
 * existed — and repairs the one gap the live recorder cannot close by itself.
 *
 * Two jobs, one sweep. The ledger is newer than the conversations it accounts
 * for, so without this the Stats page would open empty on an install with a
 * year of history behind it. And because the recorder writes AFTER the bus
 * publishes, a daemon that dies in that window leaves one turn unrecorded; the
 * next boot picks it up here.
 *
 * Safe on every boot because a turn is keyed by its own transcript row —
 * re-running this recovers nothing it already holds, so there is no "have I
 * migrated yet" flag to keep, and no way for one to be wrong.
 *
 * What it CANNOT recover is a turn whose transcript row is already gone: a run
 * deleted before the ledger existed took its history with it, permanently. That
 * is the asymmetry the ledger exists to stop from recurring, not one it can
 * undo.
 *
 * The same two jobs are done for POLLED spend ({@link backfillPolledSpend}):
 * seeding the ledger's polled row for every run the poll priced before that row
 * existed, and repairing one the recorder missed — a daemon that died between
 * the poll's run write and the ledger write. It carries the same limit: a run
 * deleted before its polled row was written took that bill with it.
 *
 * The activity ledger ({@link backfillActivity}) is seeded the same way, from
 * the runs that still exist: a thread for each, and the pull requests each one
 * recorded. It carries the same limit — a run deleted before the ledger existed
 * took its thread and its pull requests with it.
 */
@Injectable()
export class UsageBackfillService implements OnModuleInit {
  private readonly logger = new Logger(UsageBackfillService.name);

  /** What the launch left to {@link catchUpQuietly}; null when nothing is. */
  private behind: { since: Date; before: Date } | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly itemDao: ItemDao,
    private readonly runDao: RunDao,
    private readonly nodeStateDao: NodeStateDao,
    private readonly usageDao: UsageEventDao,
    private readonly activityDao: UsageActivityDao,
    /** Which CLIs poll their spend — absent in a spec that prices no pool. */
    @Optional() private readonly adapters?: AgentAdapterRegistry,
    @Optional() private readonly heldWork?: HeldWorkService,
  ) {}

  /**
   * How far back a launch re-reads: the newest turn the ledger holds, less a
   * generous margin — or nothing at all on a ledger that is still empty.
   *
   * The margin is what makes the watermark safe. Turns from different runs
   * interleave, so a turn slightly OLDER than the newest recorded one can still
   * be unrecorded: the daemon died between its item write and its ledger write
   * while another run's later turn got through. That window is milliseconds
   * wide, so a day of overlap is enormous headroom, and re-reading one day of
   * turns on each launch is bounded in a way that re-reading all of history is
   * not.
   */
  private async sweepFloor(em: EntityManager): Promise<Date | undefined> {
    const watermark = await this.usageDao.latestOccurredAt(em);
    return watermark === undefined || watermark === null
      ? undefined
      : new Date(watermark.getTime() - SWEEP_OVERLAP_MS);
  }

  /**
   * A ledger with no turn yet is seeded before the daemon listens: a page that
   * opened onto a half-swept one would show a total that grew while the user
   * looked at it, which reads as the app losing track of their money. One that
   * holds turns can be missing only what a daemon lost mid-write, which is not
   * worth holding every request for: {@link catchUpQuietly} reads it after the
   * launch. The activity sweep also runs behind the boot: it reads every run,
   * and nothing needs it before the window does.
   *
   * The cost is proportional to FINISHED TURNS rather than to transcript size,
   * which is a property of `Item`'s `kind` index — that index exists for this
   * query and nothing else, so removing it turns every read into a full scan
   * of the user's whole history. It is logged with its duration, so a profile
   * large enough to make it noticeable says so rather than being guessed at.
   */
  async onModuleInit(): Promise<void> {
    // Each sweep fails on its own: a transcript that could not be read is no
    // reason to leave the polled bills or the activity ledger unseeded, nor the
    // reverse.
    //
    // Nothing here may read the whole transcript: the window waits on this
    // method. A one-off repair that joined every ledger row to its transcript
    // row ran here on every launch and was measured at 7-30 s on a 5.9 GB
    // profile (cold cache) while moving nothing, which pushed the boot past
    // the supervisor's start deadline.
    await this.quietly('usage backfill', async () => {
      const since = await this.sweepFloor(this.em.fork());
      if (since === undefined) {
        await this.backfill({
          onProgress: () => reportBootStep('usage-ledger'),
        });
      } else {
        this.behind = { since, before: new Date() };
      }
    });
    await this.quietly('polled spend backfill', () =>
      this.backfillPolledSpend(),
    );
    // The activity sweep reads every run on every launch, and the window is not
    // answered until this method returns. Nothing needs it before then, so it runs
    // behind the boot.
    void this.backfillActivityQuietly();
  }

  /**
   * The turns a seeded ledger may have missed, read after the daemon listens.
   * Never throws.
   */
  async catchUpQuietly(): Promise<void> {
    const behind = this.behind;
    this.behind = null;
    if (behind !== null) {
      await this.quietly('usage backfill', () => this.backfill(behind));
    }
  }

  private async quietly(
    name: string,
    sweep: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await sweep();
    } catch (err) {
      // A ledger that could not be seeded is a page with gaps, not a daemon
      // that must refuse to start — every other feature works without it.
      this.logger.warn(
        `${name} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** {@link backfillActivity} with its failure logged rather than thrown. */
  private async backfillActivityQuietly(): Promise<void> {
    try {
      await this.backfillActivity();
    } catch (err) {
      this.logger.warn(
        `activity backfill failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Restate every priced run's polled spend in the ledger, writing only the
   * rows that moved; returns how many did.
   *
   * Unbounded by a watermark, unlike the turn sweep, and cheap for the reason
   * that sweep is not: it reads RUNS, not transcript, and only the ones the
   * poll ever priced — one row per polled conversation the machine holds.
   * Re-running it is harmless because the row is keyed per run and rewritten
   * in place (`UsageEventDao.recordPolledSpend`), so an unchanged run writes
   * nothing.
   */
  async backfillPolledSpend(): Promise<number> {
    const em = this.em.fork();
    // Only the columns the row is built from, and untracked.
    const priced: PolledSpendRun[] = await this.runDao.getAll(
      { polledCostCents: { $gt: 0 } },
      {
        fields: [...POLLED_SPEND_RUN_FIELDS],
        disableIdentityMap: true,
      },
      em,
    );
    const held = await this.usageDao.polledSpendRows(
      priced.map((run) => run.id),
      em,
    );
    // Whose money a TEAM run's bill is comes off its members' shares — one
    // read for every such run rather than one per run.
    const sharesByRun = new Map<
      string,
      Awaited<ReturnType<NodeStateDao['polledSharesForRuns']>>
    >();
    for (const share of await this.nodeStateDao.polledSharesForRuns(
      priced.filter((run) => run.agentKind === null).map((run) => run.id),
      em,
    )) {
      sharesByRun.set(share.runId, [
        ...(sharesByRun.get(share.runId) ?? []),
        share,
      ]);
    }
    const models = await this.usageDao.latestReportedModels(
      priced.map((run) => run.id),
      em,
    );
    let written = 0;
    for (const run of priced) {
      const shares = sharesByRun.get(run.id) ?? [];
      const pollsSpend = (kind: AgentKind): boolean =>
        pollsSpendFor(this.adapters?.all() ?? new Map(), kind);
      const agentKind = polledAgentKind(run, shares, pollsSpend);
      const rows = polledSpendRows(
        run,
        agentKind,
        agentKind === null
          ? null
          : (models.get(run.id)?.get(agentKind) ?? null),
        shares,
        pollsSpend,
      );
      if (
        rows.length > 0 &&
        (await this.usageDao.recordPolledSpend(
          run.id,
          rows,
          em,
          held.get(run.id) ?? [],
        ))
      ) {
        written += 1;
      }
    }
    if (written > 0) {
      this.logger.log(
        `polled spend backfill restated ${written} of ${priced.length} priced run(s)`,
      );
    }
    return written;
  }

  /**
   * Returns how many turns were recovered, and how many were already held.
   * `before` leaves what was written since to the live recorder.
   */
  async backfill({
    since,
    before,
    onProgress,
  }: {
    since?: Date;
    before?: Date;
    onProgress?: () => void;
  } = {}): Promise<{ recovered: number; scanned: number }> {
    const startedAt = Date.now();
    const em = this.em.fork();
    // Sweep only what the ledger cannot already hold. The first launch after
    // this module lands has no watermark and reads everything — that is the
    // seeding pass; every launch after it is bounded by how much happened since
    // the last one, so the work stops growing with total history.
    const from = since ?? (await this.sweepFloor(em));
    const rows = await this.itemDao.allUsageRows(from, em, {
      before,
      onPage: onProgress,
    });
    if (rows.length === 0) {
      return { recovered: 0, scanned: 0 };
    }

    const known = await this.usageDao.recordedKeys(from, em);
    const missing = rows.filter((row) => !known.has(`${row.runId}:${row.seq}`));
    if (missing.length === 0) {
      return { recovered: 0, scanned: rows.length };
    }

    // Both dimension tables are read ONCE and indexed in memory. A lookup per
    // row would be two queries per turn on a sweep whose whole point is to be
    // cheap enough to run unconditionally at every boot.
    const runs = new Map(
      (await this.runDao.getAll({}, undefined, em)).map((run) => [run.id, run]),
    );
    const nodes = new Map(
      (await this.nodeStateDao.getAll({}, undefined, em)).map((node) => [
        `${node.runId}:${node.memberId}`,
        node,
      ]),
    );

    // Once per (run, member) rather than per turn: the team's name is read
    // out of the run's snapshot, a whole team document, and a sweep that
    // re-parsed it for every turn of a long run would pay for the same string
    // thousands of times.
    const dimensionsByNode = new Map<string, UsageDimensions>();
    const dimensionsOf = (
      runId: string,
      memberId: string | null,
    ): UsageDimensions => {
      const key = JSON.stringify([runId, memberId]);
      const known = dimensionsByNode.get(key);
      if (known) {
        return known;
      }
      const fresh = usageDimensions(
        runs.get(runId) ?? null,
        memberId === null ? null : (nodes.get(`${runId}:${memberId}`) ?? null),
      );
      dimensionsByNode.set(key, fresh);
      return fresh;
    };

    let recovered = 0;
    let seen = 0;
    const slice = eventLoopSlicer();
    for (const row of missing) {
      await slice();
      if ((seen += 1) % SEEDED_TURNS_PER_REPORT === 0) {
        onProgress?.();
      }
      let payload: unknown;
      try {
        payload = JSON.parse(row.payload);
      } catch {
        continue;
      }
      const figures = usageFiguresFrom(payload);
      if (!figures) {
        continue;
      }
      const dimensions = dimensionsOf(row.runId, row.memberId);
      const input: UsageEventInput = {
        runId: row.runId,
        memberId: row.memberId,
        seq: row.seq,
        occurredAt: row.createdAt,
        // The same reading the live recorder takes: the model the CLI
        // reported, over the one the run asked for, and a pool member's own.
        ...forTurn(dimensions, reportedModelOf(payload), turnMemberOf(payload)),
        ...figures,
        heldMs: (await this.heldWork?.heldOfTurn(row.runId, row)) ?? null,
      };
      if (await this.usageDao.recordOnce(input, em)) {
        recovered += 1;
      }
    }

    if (recovered > 0) {
      this.logger.log(
        `usage backfill recovered ${recovered} turn(s) from ${rows.length} transcript row(s) in ${
          Date.now() - startedAt
        }ms`,
      );
    }
    return { recovered, scanned: rows.length };
  }

  /**
   * Seed the activity ledger from the runs that exist now: a `thread` row for
   * every run, and a `pull_request` row for every pull request a run's own
   * record says it opened. Returns how many rows of each kind it wrote.
   *
   * Cheap enough to repeat on every launch, so it keeps no marker that could be
   * wrong: it reads RUNS, and both writes are idempotent at the DAO — the
   * database refuses a second row for a thread or a pull request — so an
   * unchanged history writes nothing. The transcript is read for one fact only,
   * when a pull request was captured, every capture of the launch in one read
   * ({@link ItemDao.earliestToolResultTimesOf}).
   *
   * Beside the history from before the ledger it picks up what the live recorder
   * missed: a daemon that died between a run's insert and the ledger's.
   */
  async backfillActivity(): Promise<{ threads: number; pullRequests: number }> {
    const startedAt = Date.now();
    const em = this.em.fork();
    const runs: ActivityRun[] = await this.runDao.getAll(
      {},
      { fields: [...ACTIVITY_RUN_FIELDS], disableIdentityMap: true },
      em,
    );
    // Every run's pull requests are dated in ONE read of the transcript for the whole launch, not one
    // read per run that opened a pull request, and the runs below are then only written.
    const opened = new Map<string, readonly OpenedPullRequest[]>();
    for (const run of runs) {
      const captured = readRunPullRequests(run.pullRequests);
      if (captured.length > 0) {
        opened.set(run.id, captured);
      }
    }
    const capturedAt = await this.itemDao.earliestToolResultTimesOf(
      [...opened].flatMap(([runId, captured]) =>
        captured.map((pullRequest) => ({ runId, seq: pullRequest.seq })),
      ),
      em,
    );
    // Every fact the runs imply, written in one pass: the ledger is asked once which it
    // already holds (`insertMissing`), so an unchanged history costs one read.
    const facts = runs.flatMap((run) => [
      threadFact(run.id, run.createdAt),
      ...this.pullRequestFacts(
        run,
        opened.get(run.id) ?? [],
        capturedAt.get(run.id),
      ),
    ]);
    const written = await this.activityDao.insertMissing(facts, em);
    const threads = written.thread;
    const pullRequests = written.pull_request;
    if (threads + pullRequests > 0) {
      this.logger.log(
        `activity backfill recorded ${threads} thread(s) and ${pullRequests} pull request(s) from ${runs.length} run(s) in ${
          Date.now() - startedAt
        }ms`,
      );
    }
    return { threads, pullRequests };
  }

  /**
   * The pull requests one run opened, as ledger facts.
   *
   * A run keeps a pull request's identity and the `seq` of the transcript row it
   * was captured at, but not WHEN, and the Stats page counts it on the day it
   * was opened — so the date is that row's. With the row gone the run's own
   * creation stands in: the earliest day the thread could have opened it, which
   * counts the pull request somewhere rather than dropping it.
   */
  private pullRequestFacts(
    run: ActivityRun,
    opened: readonly OpenedPullRequest[],
    capturedAt: ReadonlyMap<number, Date> | undefined,
  ): ActivityFact[] {
    return opened.map((pullRequest) =>
      pullRequestFact({
        runId: run.id,
        owner: pullRequest.owner,
        repo: pullRequest.repo,
        number: pullRequest.number,
        url: pullRequest.url,
        occurredAt: capturedAt?.get(pullRequest.seq) ?? run.createdAt,
      }),
    );
  }
}
