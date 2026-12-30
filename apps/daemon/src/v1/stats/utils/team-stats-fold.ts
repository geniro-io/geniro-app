import type {
  ChatTotalsWire,
  RecommendationsTeamPopulation,
} from '../../agents/chat.types';
import { wallTurnKey } from '../../agents/dao/wall-turn.dao';
import { pullRequestOutcomeKey } from '../../agents/utils/pull-request-ref';
import { roundUsd } from '../../agents/utils/team-runs-fold';
import {
  addPolledSpend,
  addUsage,
  emptyTotals,
} from '../../agents/utils/usage-figures';
import type { UsageEvent } from '../entity/usage-event.entity';
import type {
  MemberAssessmentEntryWire,
  MemberChangeWire,
  RunOutcomeLedgerRow,
  TeamStatsDayWire,
  TeamStatsMemberWire,
  TeamStatsOutcomesWire,
  TeamStatsWire,
  ThreadLedgerRow,
} from '../stats.types';
import type { MemberWork } from './member-work-fold';
import { isSpendWithoutTurn } from './polled-spend';
import { type StatsPeriod, usageWithin, withinPeriod } from './stats-period';
import { totalsByRun, type UsageLedgerRow } from './team-versions-fold';
import { localDateKey } from './usage-fold';

/** One `usage_events` row as this fold reads it. */
export type TeamStatsUsageRow = UsageLedgerRow &
  Pick<UsageEvent, 'memberId' | 'occurredAt'>;

export interface TeamStatsInput {
  slug: string;
  /** Every thread row stamped with the team, a deleted run's included. */
  threads: readonly ThreadLedgerRow[];
  /** Every ledger row of those runs. */
  usage: readonly TeamStatsUsageRow[];
  /** The CLIs whose money is polled from the account (`pollsSpendFor`). */
  polledKinds: readonly string[];
  /** The team's pull request outcomes, one per pull request (`newestOutcomes`). */
  outcomes: readonly RunOutcomeLedgerRow[];
  /**
   * geniro's clock for turns no CLI timed, keyed by `wallTurnKey(runId, seq)` —
   * the seq of the turn's own ledger row.
   */
  wallTurns?: ReadonlyMap<string, number>;
  /** Each member's work from the metric ledgers (`foldMemberWork`). */
  memberWork?: ReadonlyMap<string, MemberWork>;
  /** Each member's assessments, newest first (`assessmentsByMember`). */
  assessments?: ReadonlyMap<string, readonly MemberAssessmentEntryWire[]>;
  /** Each member's changes between versions, newest first (`foldMemberChanges`). */
  changes?: ReadonlyMap<string, readonly MemberChangeWire[]>;
  /** Each member's commits over every run of the team (`MemberCommitDao.countsBySlug`). */
  commits?: ReadonlyMap<string, number>;
  /** Counts only what fell in it: turns and outcomes by their own time, runs by their start. */
  period?: Partial<StatsPeriod>;
}

/** Usage rows with geniro's clock in place of a missing CLI time, keyed by `wallTurnKey(runId, seq)`. */
export function withWallTimes<Row extends TeamStatsUsageRow>(
  usage: readonly Row[],
  wallTurns: ReadonlyMap<string, number> | undefined,
): Row[] {
  return usage.map((row) => {
    const wall = wallTurns?.get(wallTurnKey(row.runId, row.seq));
    return wall === undefined ||
      row.durationMs !== null ||
      isSpendWithoutTurn(row)
      ? row
      : { ...row, durationMs: wall };
  });
}

/**
 * Every run of a team beside the few an analysis read: `threads` holds each one,
 * `totals` what the ledgers kept of it, and a per-run figure divides by the runs
 * that measured it.
 */
export function foldTeamPopulation(
  threads: readonly Pick<ThreadLedgerRow, 'runId'>[],
  totals: ReadonlyMap<string, ChatTotalsWire>,
): RecommendationsTeamPopulation {
  const runs = threads.flatMap(({ runId }) => {
    const own = totals.get(runId);
    return own === undefined ? [] : [own];
  });
  const costs = runs.flatMap(({ costUsd }) =>
    costUsd === null ? [] : [costUsd],
  );
  const worked = runs.flatMap(({ workedMs }) =>
    workedMs === null ? [] : [workedMs],
  );
  const sum = (values: readonly number[]): number =>
    values.reduce((total, value) => total + value, 0);
  return {
    runs: threads.length,
    perRun: {
      costUsd: costs.length === 0 ? null : roundUsd(sum(costs) / costs.length),
      pricedRuns: costs.length,
      workedMs:
        worked.length === 0 ? null : Math.round(sum(worked) / worked.length),
      timedRuns: worked.length,
      turns:
        threads.length === 0
          ? 0
          : Math.round(
              (sum(runs.map(({ turns }) => turns)) / threads.length) * 10,
            ) / 10,
    },
  };
}

export type OutcomeCounts = Pick<
  TeamStatsOutcomesWire,
  'accepted' | 'changesRequested' | 'notYet' | 'notNeeded'
>;

const OUTCOME_FIELD: Record<
  RunOutcomeLedgerRow['acceptance'],
  keyof OutcomeCounts
> = {
  accepted: 'accepted',
  changes_requested: 'changesRequested',
  not_yet: 'notYet',
  not_needed: 'notNeeded',
};

/** What a team did in one column of its charts. */
export interface TeamDayCell {
  runs: number;
  spend: ChatTotalsWire;
  byMember: Map<string, ChatTotalsWire>;
  outcomes: OutcomeCounts;
}

export function emptyDayCell(): TeamDayCell {
  return {
    runs: 0,
    spend: emptyTotals(),
    byMember: new Map(),
    outcomes: { accepted: 0, changesRequested: 0, notYet: 0, notNeeded: 0 },
  };
}

function addSpend(totals: ChatTotalsWire, row: TeamStatsUsageRow): void {
  if (!isSpendWithoutTurn(row)) {
    addUsage(totals, row);
  } else if ((row.costUsd ?? 0) > 0) {
    addPolledSpend(totals, row.costUsd ?? 0, 0, row.estimatedCostUsd);
  }
}

/** The rows by the column `keyOf` files each under; a column with no row is absent. */
export function foldTeamDays({
  threads,
  usage,
  outcomes,
  keyOf,
}: {
  threads: readonly ThreadLedgerRow[];
  usage: readonly TeamStatsUsageRow[];
  outcomes: readonly RunOutcomeLedgerRow[];
  keyOf: (at: Date) => string;
}): Map<string, TeamDayCell> {
  const days = new Map<string, TeamDayCell>();
  const cellAt = (at: Date): TeamDayCell => {
    const key = keyOf(at);
    const cell = days.get(key) ?? emptyDayCell();
    days.set(key, cell);
    return cell;
  };
  for (const thread of threads) {
    cellAt(thread.occurredAt).runs += 1;
  }
  for (const row of usage) {
    const cell = cellAt(row.occurredAt);
    addSpend(cell.spend, row);
    if (row.memberId !== null) {
      const own = cell.byMember.get(row.memberId) ?? emptyTotals();
      cell.byMember.set(row.memberId, own);
      addSpend(own, row);
    }
  }
  for (const outcome of outcomes) {
    cellAt(outcome.occurredAt).outcomes[OUTCOME_FIELD[outcome.acceptance]] += 1;
  }
  return days;
}

/** Whether the user accepted a pull request or sent it back, and how often it was sent back is known. */
export function isDecided({
  acceptance,
  changesRequestedRounds,
}: Pick<
  RunOutcomeLedgerRow,
  'acceptance' | 'changesRequestedRounds'
>): boolean {
  return (
    changesRequestedRounds !== null &&
    (acceptance === 'accepted' || acceptance === 'changes_requested')
  );
}

/**
 * One row per pull request, its newest: chats of one team may each have recorded
 * a result for it. A round that sent it back in any of them stays counted.
 */
export function newestOutcomes(
  outcomes: readonly RunOutcomeLedgerRow[],
): RunOutcomeLedgerRow[] {
  const byPullRequest = new Map<string, RunOutcomeLedgerRow[]>();
  for (const outcome of outcomes) {
    const key = pullRequestOutcomeKey({
      owner: outcome.prOwner,
      repo: outcome.prRepo,
      number: outcome.prNumber,
      url: outcome.prUrl,
    });
    byPullRequest.set(key, [...(byPullRequest.get(key) ?? []), outcome]);
  }
  return [...byPullRequest.values()].map((rows) => {
    const newest = rows.reduce((last, row) =>
      row.occurredAt.getTime() >= last.occurredAt.getTime() ? row : last,
    );
    const earlier = rows
      .filter((row) => row !== newest)
      .reduce(
        (rounds, row) =>
          rounds +
          Math.max(
            row.changesRequestedRounds ?? 0,
            row.acceptance === 'changes_requested' ? 1 : 0,
          ),
        0,
      );
    return earlier === 0
      ? newest
      : {
          ...newest,
          changesRequestedRounds:
            (newest.changesRequestedRounds ?? 0) + earlier,
        };
  });
}

/** A set of pull request outcomes counted, and how many were accepted at once. */
export function foldOutcomes(
  outcomes: readonly RunOutcomeLedgerRow[],
): TeamStatsOutcomesWire {
  const counts: OutcomeCounts = emptyDayCell().outcomes;
  let sentBackOnce = 0;
  let decided = 0;
  let firstTime = 0;
  for (const { acceptance, changesRequestedRounds: rounds } of outcomes) {
    counts[OUTCOME_FIELD[acceptance]] += 1;
    if (acceptance === 'changes_requested' || (rounds ?? 0) > 0) {
      sentBackOnce += 1;
    }
    if (isDecided({ acceptance, changesRequestedRounds: rounds })) {
      decided += 1;
      firstTime += acceptance === 'accepted' && rounds === 0 ? 1 : 0;
    }
  }
  return {
    total: outcomes.length,
    ...counts,
    sentBackOnce,
    firstTimeShare: decided === 0 ? null : firstTime / decided,
  };
}

interface MemberCell {
  spend: ChatTotalsWire;
  measuredMs: number;
  agentKind: string | null;
  agentKindAt: number;
}

/** A team's money, turns and worked time, added up over what each of its runs cost. */
export function sumRunTotals(runs: Iterable<ChatTotalsWire>): ChatTotalsWire {
  const totals = emptyTotals();
  for (const run of runs) {
    totals.turns += run.turns;
    totals.costUsd = sum(totals.costUsd, run.costUsd);
    totals.estimatedCostUsd = sum(
      totals.estimatedCostUsd,
      run.estimatedCostUsd,
    );
    totals.workedMs = sum(totals.workedMs, run.workedMs);
  }
  return totals;
}

/** One team's statistics, folded over every row its runs left in the ledgers. */
export function foldTeamStats(
  input: TeamStatsInput,
): Omit<TeamStatsWire, 'metrics' | 'from' | 'to'> {
  const within = withinPeriod(input.period);
  const counts = usageWithin(input.period);
  const started = input.threads.filter((row) => within(row.occurredAt));
  let measuredWorkedMs = 0;
  const measuredOf = new Map<TeamStatsUsageRow, number>();
  const usage = input.usage.flatMap((row) => {
    if (!counts(row)) {
      return [];
    }
    const wall = input.wallTurns?.get(wallTurnKey(row.runId, row.seq));
    if (
      wall === undefined ||
      row.durationMs !== null ||
      isSpendWithoutTurn(row)
    ) {
      return [row];
    }
    const timed = { ...row, durationMs: wall };
    measuredWorkedMs += wall;
    measuredOf.set(timed, wall);
    return [timed];
  });
  const totals = sumRunTotals(totalsByRun(usage, input.polledKinds).values());

  const members = new Map<string, MemberCell>();
  const memberOf = (memberId: string): MemberCell => {
    const existing = members.get(memberId);
    if (existing !== undefined) {
      return existing;
    }
    const fresh: MemberCell = {
      spend: emptyTotals(),
      measuredMs: 0,
      agentKind: null,
      agentKindAt: Number.NEGATIVE_INFINITY,
    };
    members.set(memberId, fresh);
    return fresh;
  };

  for (const row of usage) {
    if (row.memberId === null) {
      continue;
    }
    const member = memberOf(row.memberId);
    member.measuredMs += measuredOf.get(row) ?? 0;
    addSpend(member.spend, row);
    const at = isSpendWithoutTurn(row)
      ? Number.NEGATIVE_INFINITY
      : row.occurredAt.getTime();
    if (row.agentKind !== null && at >= member.agentKindAt) {
      member.agentKind = row.agentKind;
      member.agentKindAt = at;
    }
  }

  for (const memberId of [
    ...(input.memberWork?.keys() ?? []),
    ...(input.assessments?.keys() ?? []),
    ...(input.changes?.keys() ?? []),
    ...(input.commits?.keys() ?? []),
  ]) {
    memberOf(memberId);
  }

  const runIds = new Set(input.threads.map((thread) => thread.runId));
  const outcomes = input.outcomes.filter(
    (outcome) => runIds.has(outcome.runId) && within(outcome.occurredAt),
  );
  const days = foldTeamDays({
    threads: started,
    usage,
    outcomes,
    keyOf: localDateKey,
  });

  return {
    slug: input.slug,
    runs: started.length,
    costUsd: totals.costUsd,
    estimatedCostUsd: totals.estimatedCostUsd,
    turns: totals.turns,
    workedMs: totals.workedMs,
    measuredWorkedMs,
    outcomes: foldOutcomes(outcomes),
    days: [...days]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, cell]): TeamStatsDayWire => ({
        day,
        runs: cell.runs,
        costUsd: cell.spend.costUsd,
        turns: cell.spend.turns,
        workedMs: cell.spend.workedMs,
        outcomes: Object.values(cell.outcomes).reduce((a, b) => a + b, 0),
      })),
    byMember: [...members]
      .map(([memberId, cell]): TeamStatsMemberWire => ({
        memberId,
        agentKind: cell.agentKind,
        costUsd: cell.spend.costUsd,
        turns: cell.spend.turns,
        workedMs: cell.spend.workedMs,
        measuredWorkedMs: cell.measuredMs,
        commits: input.commits?.get(memberId) ?? 0,
        runs: input.memberWork?.get(memberId)?.runs ?? 0,
        perRun: input.memberWork?.get(memberId)?.perRun ?? {
          costUsd: null,
          workedMs: null,
        },
        work: input.memberWork?.get(memberId)?.work ?? null,
        changes: [...(input.changes?.get(memberId) ?? [])],
        assessments: [...(input.assessments?.get(memberId) ?? [])],
      }))
      .sort(
        (a, b) =>
          (b.costUsd ?? 0) - (a.costUsd ?? 0) ||
          b.turns - a.turns ||
          a.memberId.localeCompare(b.memberId),
      ),
  };
}

function sum(total: number | null, value: number | null): number | null {
  return value === null ? total : (total ?? 0) + value;
}
