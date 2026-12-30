import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import type {
  ChatTotalsWire,
  RecommendationsTeamPopulation,
} from '../../agents/chat.types';
import { GoalDao } from '../../agents/dao/goal.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { WallTurnDao } from '../../agents/dao/wall-turn.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { readAnalysedRuns } from '../../agents/utils/analysed-runs';
import { budgetedReads } from '../../agents/utils/before-deadline';
import { eventLoopSlicer } from '../../agents/utils/event-loop-slices';
import { pollsSpendFor } from '../../agents/utils/polled-spend';
import { TeamChangeLogService } from '../../teams/services/team-change-log.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import type { Team } from '../../teams/teams.types';
import { teamOfCanonical } from '../../teams/utils/team-version';
import { MemberAssessmentDao } from '../dao/member-assessment.dao';
import { MemberCommitDao } from '../dao/member-commit.dao';
import { MetricLedgerDao } from '../dao/metric-ledger.dao';
import { TeamRecommendationDao } from '../dao/team-recommendation.dao';
import { TeamVersionDao } from '../dao/team-version.dao';
import { UsageActivityDao } from '../dao/usage-activity.dao';
import { UsageEventDao, type UsageRunRow } from '../dao/usage-event.dao';
import type {
  HistoryRecommendationStatus,
  MemberAssessmentEntryWire,
  MemberAssessmentRow,
  TeamFiguresWire,
  TeamImprovementsWire,
  TeamResultsWire,
  TeamStatsWire,
  TeamVersionsWire,
  ThreadLedgerRow,
} from '../stats.types';
import { foldMemberChanges } from '../utils/member-change-fold';
import {
  assessmentsByMember,
  foldMemberWork,
  memberRunCells,
} from '../utils/member-work-fold';
import { lastDays, withinPeriod } from '../utils/stats-period';
import { recommendationStatusOf } from '../utils/team-history-fold';
import {
  foldTeamImprovements,
  suggestedBy,
  type TeamImprovementsInput,
} from '../utils/team-improvements-fold';
import {
  coveredPeriod,
  earliestOf,
  foldTeamResults,
  type TeamResultsInput,
} from '../utils/team-results-fold';
import {
  foldTeamPopulation,
  foldTeamStats,
  newestOutcomes,
  sumRunTotals,
  withWallTimes,
} from '../utils/team-stats-fold';
import { totalsByRun } from '../utils/team-versions-fold';
import { foldPeriodMetrics } from '../utils/thread-metrics-fold';
import { localDateKey } from '../utils/usage-fold';
import { TeamVersionsService } from './team-versions.service';

/** A team's recorded versions as numbered by the versions table. */
interface VersionNumbers {
  ref: (version: string) => { number: number | null; current: boolean };
}

/** What a team's runs left in the ledgers, over its whole history. */
interface TeamLedger extends Pick<
  TeamResultsInput,
  'polledKinds' | 'goals' | 'threadOutcomes' | 'stages' | 'calls' | 'outcomes'
> {
  place: { team: string; child: string | null };
  threads: ThreadLedgerRow[];
  usage: UsageRunRow[];
  wallTurns: ReadonlyMap<string, number>;
  /** Of the pull requests ever accepted, the newest row that says so. */
  accepted: TeamImprovementsInput['accepted'];
  /** Of a team's rows, those of a based team's own share when that is asked for. */
  ofThese: <T extends { runId: string }>(rows: T[]) => T[];
}

/**
 * One team's runs, spend, outcomes, members and thread metrics, read from the ledgers alone so
 * runs and chats that are gone still count. Every figure is folded over every
 * row of every run stamped with the team (`foldTeamStats`), never a page of them.
 */
@Injectable()
export class TeamStatsService {
  private readonly logger = new Logger(TeamStatsService.name);
  /**
   * Who does each stage, by version. A version is the hash of its team, so what is
   * read of it never changes, while the page is read again after every recorded turn.
   */
  private readonly stageOwners = new Map<string, StageOwners>();

  constructor(
    private readonly em: EntityManager,
    private activityDao: UsageActivityDao,
    private usageDao: UsageEventDao,
    private readonly adapters: AgentAdapterRegistry,
    private ledger: MetricLedgerDao,
    private goals: GoalDao,
    private wallTurns: WallTurnDao,
    private assessments: MemberAssessmentDao,
    private recommendations: TeamRecommendationDao,
    private runDao: RunDao,
    private versions: TeamVersionsService,
    private versionDao: TeamVersionDao,
    private changeLog: TeamChangeLogService,
    private commits: MemberCommitDao,
    private readonly store: TeamStoreService,
  ) {
    this.activityDao = budgetedReads(activityDao);
    this.usageDao = budgetedReads(usageDao);
    this.ledger = budgetedReads(ledger);
    this.goals = budgetedReads(goals);
    this.wallTurns = budgetedReads(wallTurns);
    this.assessments = budgetedReads(assessments);
    this.recommendations = budgetedReads(recommendations);
    this.runDao = budgetedReads(runDao);
    this.versions = budgetedReads(versions);
    this.versionDao = budgetedReads(versionDao);
    this.changeLog = budgetedReads(changeLog);
    this.commits = budgetedReads(commits);
  }

  /** The team `slug` names in the ledgers, and the team based on it whose share alone is asked for. */
  private async placeOf(
    slug: string,
  ): Promise<{ team: string; child: string | null }> {
    const base = await this.store.baseSlugOf(slug).catch(() => null);
    return base === null || base === slug
      ? { team: slug, child: null }
      : { team: base, child: slug };
  }

  /** The runs of a team, or a based team's share of its base's. */
  private async threadsOf(
    { team, child }: { team: string; child: string | null },
    em: EntityManager,
  ): Promise<ThreadLedgerRow[]> {
    const threads = await this.activityDao.threadRowsBySlug(team, em);
    return child === null
      ? threads
      : threads.filter((thread) => thread.child === child);
  }

  /** Every row the team's runs left in the ledgers, its tool journal apart. */
  private async ledgerOf(slug: string, em: EntityManager): Promise<TeamLedger> {
    const place = await this.placeOf(slug);
    const threads = await this.threadsOf(place, em);
    const scope = { teamSlug: place.team };
    const runIds = threads.map((thread) => thread.runId);
    const own = new Set(runIds);
    const ofThese = <T extends { runId: string }>(rows: T[]): T[] =>
      place.child === null ? rows : rows.filter(({ runId }) => own.has(runId));
    const [goals, threadOutcomes, stages, calls, outcomes] = await Promise.all([
      this.goals.statusesOf(scope, em).then(ofThese),
      this.ledger.threadOutcomes(scope, em).then(ofThese),
      this.ledger.stages(scope, em).then(ofThese),
      this.ledger.calls(scope, em).then(ofThese),
      this.activityDao.runOutcomes(scope, em).then(ofThese),
    ]);
    const adapters = this.adapters.all();
    return {
      place,
      threads,
      ofThese,
      goals,
      threadOutcomes,
      stages,
      calls,
      outcomes: newestOutcomes(outcomes),
      accepted: newestOutcomes(
        outcomes.filter(({ acceptance }) => acceptance === 'accepted'),
      ),
      usage: await this.usageDao.rowsByRuns(runIds, em),
      wallTurns: await this.wallTurns.turnsOfRuns(runIds, em),
      polledKinds: [...adapters.keys()].filter((kind) =>
        pollsSpendFor(adapters, kind),
      ),
    };
  }

  /**
   * What the team did over a period, for its Results page: everything but what
   * only the pages behind it show, whose reads take the tool journal and every
   * recorded version apart.
   */
  async results(asked: string, days?: number): Promise<TeamResultsWire> {
    const now = new Date();
    const period = lastDays(days, now);
    const em = this.em.fork();
    const ledger = await this.ledgerOf(asked, em);
    const { place, threads } = ledger;
    const assessments = await this.assessments.rowsOf(place.team, em);
    const [toolCalls, ...since] = await Promise.all([
      this.ledger.toolCallCount(
        { teamSlug: place.team, child: place.child, ...period },
        em,
      ),
      this.activityDao.outcomesCountedSince(em),
      this.goals.earliestAt(em),
      this.commits.earliestAt(em),
      this.ledger.earliestToolCallAt(em),
    ]);
    const [pullRequests, goals, commits, heldToolCalls] = since.map((at) =>
      at === null ? null : localDateKey(at),
    );
    return foldTeamResults({
      ...ledger,
      slug: asked,
      asked: period,
      now,
      stageOwners: stageOwnersOf(
        await this.stageOwnersByVersion(place.team, threads, em),
        threads,
      ),
      toolCalls,
      commits: await this.commits.countsBySlug(
        place.team,
        em,
        place.child,
        period,
      ),
      scores: [
        ...new Map(assessments.map((row) => [row.memberId, row])).values(),
      ].map(({ memberId, quality, filedAt, summary }) => ({
        memberId,
        quality,
        filedAt: filedAt.toISOString(),
        summary,
      })),
      countedSince: {
        pullRequests: pullRequests ?? null,
        goals: goals ?? null,
        commits: commits ?? null,
        toolCalls: heldToolCalls ?? null,
      },
    });
  }

  /** How the team's work goes over a period, and what its analyses suggested and changed: the ledgers alone, without the tool journal. */
  async improvements(
    asked: string,
    days?: number,
  ): Promise<TeamImprovementsWire> {
    const now = new Date();
    const em = this.em.fork();
    const { place, ...ledger } = await this.ledgerOf(asked, em);
    return foldTeamImprovements({
      ...ledger,
      ...(await this.analysesOf(place.team, em)),
      slug: asked,
      base:
        place.child === null
          ? null
          : {
              slug: place.team,
              name:
                (await this.store.nameOf(place.team).catch(() => null)) ??
                place.team,
            },
      asked: lastDays(days, now),
      now,
    });
  }

  /** What was ever suggested about a team, and its analyses that still exist, newest first. */
  private async analysesOf(
    slug: string,
    em: EntityManager,
  ): Promise<
    Pick<
      TeamImprovementsInput,
      'recommendations' | 'analyses' | 'analysisStarts'
    >
  > {
    const recommendations = await this.recommendations.rowsOf(slug, em);
    const filedBy = new Set(
      recommendations
        .filter((row) => row.chatKind === 'analysis')
        .map((row) => row.chatRunId),
    );
    const threads = await this.activityDao.threadRowsByRuns([...filedBy], em);
    return {
      recommendations,
      analysisStarts: new Map(
        [...threads].map(([runId, { occurredAt }]) => [runId, occurredAt]),
      ),
      analyses: (await this.runDao.teamAnalysisFacts(slug, em)).map((run) => ({
        runId: run.id,
        startedAt: run.createdAt,
        status: run.status,
        archivedAt: run.archivedAt,
        chats: readAnalysedRuns(run.analysisRuns).length,
      })),
    };
  }

  /** Every figure of the team, of a period or of its whole history. An agent's changes between versions and its analyses are never cut to the period. */
  async read(asked: string, days?: number): Promise<TeamStatsWire> {
    const now = new Date();
    const period = lastDays(days, now);
    const em = this.em.fork();
    const ledger = await this.ledgerOf(asked, em);
    const { place, threads, usage, wallTurns, polledKinds, stages, calls } =
      ledger;
    const slug = place.team;
    const whole = days === undefined;
    const toolCalls = ledger.ofThese(
      await this.ledger.toolCallTallies({ teamSlug: slug, ...period }, em),
    );
    const slice = eventLoopSlicer();
    const timed = withWallTimes(usage, wallTurns);
    await slice();
    const teams = await this.teamsOf(slug, em);
    const numbers = await this.versionNumbers(slug);
    await slice();
    const stageOwners = stageOwnersOf(ownersByVersion(teams), threads);
    const everything = {
      threads,
      usage: timed,
      toolCalls,
      calls,
      stages,
      goals: ledger.goals,
      stageOwners,
    };
    const cells = memberRunCells(everything);
    await slice();
    const rows = await this.assessments.rowsOf(slug, em);
    const within = withinPeriod(period);
    const started = threads.filter((thread) => within(thread.occurredAt));
    const startedIds = new Set(started.map((thread) => thread.runId));
    const goals = ledger.goals.filter(({ runId }) => startedIds.has(runId));
    const memberWork = foldMemberWork(
      whole ? cells : memberRunCells({ ...everything, goals, period }),
    );
    const teamSpend = totalsByRun(timed, polledKinds);
    await slice();
    const changes = foldMemberChanges({
      threads,
      cells,
      teamSpend,
      teams,
      versionRef: numbers.ref,
      changeLog: await this.changeLog.entriesOf(slug),
    });
    await slice();
    const figures = foldTeamStats({
      slug: asked,
      threads,
      usage,
      wallTurns,
      polledKinds,
      outcomes: ledger.outcomes,
      memberWork,
      changes,
      commits: await this.commits.countsBySlug(slug, em, place.child, period),
      assessments: await this.assessmentsOf(
        slug,
        rows,
        threads,
        teams,
        numbers,
        em,
      ),
      period,
    });
    await slice();
    const covered = coveredPeriod(period, earliestOf(threads, usage), now);
    return {
      ...figures,
      from: localDateKey(covered.from),
      to: localDateKey(covered.to),
      metrics: foldPeriodMetrics({
        runs: started,
        goals,
        threadOutcomes: ledger.threadOutcomes,
        toolCalls,
        stages: stages.filter((row) => within(row.occurredAt)),
        calls: calls.filter((row) => within(row.occurredAt)),
      }),
    };
  }

  /** The same runs, spend and worked time as {@link read}, and how many suggestions wait, for a page that shows only those. */
  async figures(slug: string): Promise<TeamFiguresWire> {
    const em = this.em.fork();
    const place = await this.placeOf(slug);
    const threads = await this.threadsOf(place, em);
    const { costUsd, workedMs } = sumRunTotals(
      (
        await this.totalsOf(
          threads.map((thread) => thread.runId),
          em,
        )
      ).values(),
    );
    const { suggestions } = suggestedBy(await this.analysesOf(place.team, em));
    return {
      slug,
      runs: threads.length,
      costUsd,
      workedMs,
      waitingSuggestions: suggestions.length,
    };
  }

  /** Every run the team has, measured over every ledger row, whichever few an analysis read. */
  async population(slug: string): Promise<RecommendationsTeamPopulation> {
    const em = this.em.fork();
    const threads = await this.activityDao.threadRowsBySlug(slug, em);
    return foldTeamPopulation(
      threads,
      await this.totalsOf(
        threads.map((thread) => thread.runId),
        em,
      ),
    );
  }

  /** What each of these runs cost and did, over every row its ledgers hold. */
  async totalsOf(
    runIds: readonly string[],
    em: EntityManager = this.em.fork(),
  ): Promise<Map<string, ChatTotalsWire>> {
    const adapters = this.adapters.all();
    return totalsByRun(
      withWallTimes(
        await this.usageDao.rowsByRuns(runIds, em),
        await this.wallTurns.turnsOfRuns(runIds, em),
      ),
      [...adapters.keys()].filter((kind) => pollsSpendFor(adapters, kind)),
    );
  }

  /** Who does each stage in the versions these runs ran, each version's team read once. */
  private async stageOwnersByVersion(
    slug: string,
    threads: readonly ThreadLedgerRow[],
    em: EntityManager,
  ): Promise<ReadonlyMap<string, StageOwners>> {
    const unread = new Set(
      threads.flatMap(({ version }) =>
        version === null || this.stageOwners.has(version) ? [] : [version],
      ),
    );
    const owners = ownersByVersion(await this.teamsOf(slug, em, [...unread]));
    for (const [version, own] of owners) {
      this.stageOwners.set(version, own);
    }
    return this.stageOwners;
  }

  /** The team of every recorded version, or of those named, by version. */
  private async teamsOf(
    slug: string,
    em: EntityManager,
    versions?: readonly string[],
  ): Promise<Map<string, Team>> {
    const teams = new Map<string, Team>();
    const slice = eventLoopSlicer();
    for (const recorded of await this.versionDao.graphsOf(slug, em, versions)) {
      const team = teamOfCanonical(recorded.graph);
      if (team !== null) {
        teams.set(recorded.version, team);
      }
      await slice();
    }
    return teams;
  }

  private async versionNumbers(slug: string): Promise<VersionNumbers> {
    const table = await this.versionTable(slug);
    const numbers = new Map<string, number>();
    for (const row of table?.versions ?? []) {
      if (row.version !== null && row.ordinal !== null) {
        numbers.set(row.version, row.ordinal);
      }
    }
    return {
      ref: (version) => ({
        number: numbers.get(version) ?? null,
        current: version === table?.currentVersion,
      }),
    };
  }

  private async assessmentsOf(
    slug: string,
    rows: readonly MemberAssessmentRow[],
    threads: readonly ThreadLedgerRow[],
    teams: ReadonlyMap<string, Team>,
    numbers: VersionNumbers,
    em: EntityManager,
  ): Promise<Map<string, MemberAssessmentEntryWire[]>> {
    if (rows.length === 0) {
      return new Map();
    }
    const filed = await this.recommendations.rowsOf(slug, em);
    const cardKey = (chatRunId: string, cardSeq: number): string =>
      JSON.stringify([chatRunId, cardSeq]);
    const items = new Map(
      filed.map((row) => [
        JSON.stringify([row.chatRunId, row.cardSeq, row.itemId]),
        row,
      ]),
    );
    const appliedCards = new Set(
      filed.flatMap((row) =>
        row.selectedAt === null ? [] : [cardKey(row.chatRunId, row.cardSeq)],
      ),
    );
    const liveChats = await this.runDao.existingIds(
      filed.map((row) => row.chatRunId),
      em,
    );
    const followedAnalyses = await this.runDao.followedTeamAnalyses(slug, em);
    const statusOf = (
      chatRunId: string,
      cardSeq: number,
      itemId: string,
    ): HistoryRecommendationStatus | null => {
      const row = items.get(JSON.stringify([chatRunId, cardSeq, itemId]));
      return row === undefined
        ? null
        : recommendationStatusOf(
            row,
            liveChats.has(chatRunId) && !followedAnalyses.has(chatRunId),
            appliedCards.has(cardKey(chatRunId, cardSeq)),
          );
    };
    const threadOf = new Map(threads.map((thread) => [thread.runId, thread]));
    const versionsOf = (runIds: readonly string[]) =>
      [
        ...new Set(
          runIds.flatMap((runId) => {
            const version = threadOf.get(runId)?.version;
            return version === null || version === undefined ? [] : [version];
          }),
        ),
      ]
        .map(numbers.ref)
        .sort(
          (a, b) =>
            (a.number ?? Number.MAX_SAFE_INTEGER) -
            (b.number ?? Number.MAX_SAFE_INTEGER),
        );
    const adapters = [...this.adapters.all()];
    const vendorOf = (agent: string, model: string | null): string | null =>
      adapters.find(([kind]) => kind === agent)?.[1].modelVendorOf(model) ??
      null;
    const sameVendorOf = (row: MemberAssessmentRow): boolean | null => {
      const newest = row.runIds
        .flatMap((runId) => {
          const thread = threadOf.get(runId);
          return thread === undefined || thread.version === null
            ? []
            : [thread];
        })
        .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
      const member = (
        newest?.version === null || newest?.version === undefined
          ? undefined
          : teams.get(newest.version)
      )?.members.find((entry) => entry.id === row.memberId);
      const judge =
        row.judge.agent === null
          ? null
          : vendorOf(row.judge.agent, row.judge.model);
      const own =
        member === undefined
          ? null
          : vendorOf(member.agent, member.model ?? null);
      return judge === null || own === null ? null : judge === own;
    };
    return assessmentsByMember(rows, statusOf, versionsOf, sameVendorOf);
  }

  /** The versions table, or null when it cannot be read — versions are then named without a number. */
  private async versionTable(slug: string): Promise<TeamVersionsWire | null> {
    try {
      return await this.versions.read(slug);
    } catch (err) {
      this.logger.warn(
        `team ${slug}'s versions could not be read for its members: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }
}

type StageOwners = ReadonlyMap<string, readonly string[]>;

/** Who is responsible for each stage of each version. */
function ownersByVersion(
  teams: ReadonlyMap<string, Team>,
): Map<string, StageOwners> {
  return new Map(
    [...teams].map(([version, team]) => [
      version,
      new Map(
        (team.stages ?? []).map((stage) => [
          stage.id,
          [...new Set(stage.responsible ?? [])],
        ]),
      ),
    ]),
  );
}

/** Who is responsible for each stage in the team version each run ran. */
function stageOwnersOf(
  owners: ReadonlyMap<string, StageOwners>,
  threads: readonly ThreadLedgerRow[],
): (runId: string, stageId: string) => readonly string[] {
  const versionOfRun = new Map(
    threads.map((thread) => [thread.runId, thread.version]),
  );
  return (runId, stageId) => {
    const version = versionOfRun.get(runId);
    return version === null || version === undefined
      ? []
      : (owners.get(version)?.get(stageId) ?? []);
  };
}
