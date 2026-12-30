import type {
  CallLedgerRow,
  ChatEndingsWire,
  GoalLedgerRow,
  StageLedgerRow,
  TeamResultsDayWire,
  TeamResultsMemberWire,
  TeamResultsWire,
  ThreadLedgerRow,
  ThreadOutcomeLedgerRow,
} from '../stats.types';
import {
  foldMemberWork,
  memberRunCells,
  type MemberRunsInput,
} from './member-work-fold';
import {
  clampedPeriod,
  periodSteps,
  previousPeriod,
  type StatsPeriod,
  withinPeriod,
} from './stats-period';
import {
  emptyDayCell,
  foldOutcomes,
  foldTeamDays,
  foldTeamPopulation,
  foldTeamStats,
  type TeamDayCell,
  type TeamStatsInput,
  type TeamStatsUsageRow,
  withWallTimes,
} from './team-stats-fold';
import { totalsByRun } from './team-versions-fold';
import { foldPeriodMetrics, outcomeKindsOf } from './thread-metrics-fold';

export interface TeamResultsInput
  extends
    Pick<
      TeamStatsInput,
      'slug' | 'threads' | 'usage' | 'wallTurns' | 'polledKinds' | 'outcomes'
    >,
    Pick<MemberRunsInput, 'stageOwners'> {
  /** The bounds the page asked for; none reads the whole history. */
  asked: Partial<StatsPeriod>;
  now: Date;
  goals: readonly GoalLedgerRow[];
  threadOutcomes: readonly ThreadOutcomeLedgerRow[];
  stages: readonly StageLedgerRow[];
  calls: readonly CallLedgerRow[];
  /** Finished tool calls of the period, counted by the journal. */
  toolCalls: number;
  /** Each member's commits of the period. */
  commits: ReadonlyMap<string, number>;
  /** Each member's newest analysis. */
  scores: ReadonlyMap<string, NonNullable<TeamResultsMemberWire['score']>>;
  countedSince: TeamResultsWire['countedSince'];
}

/**
 * One team's Results page over a period, folded over every row its runs left in
 * the ledgers: the rows of the whole history go in, and each figure takes those
 * that fell in the period by its own date.
 */
export function foldTeamResults(input: TeamResultsInput): TeamResultsWire {
  const { threads, asked } = input;
  const usage = withWallTimes(input.usage, input.wallTurns);
  const floor = earliestOf(threads, usage);
  const end =
    asked.to === undefined || asked.to.getTime() > input.now.getTime()
      ? input.now
      : asked.to;
  const period =
    floor === null
      ? { from: asked.from ?? end, to: end }
      : clampedPeriod(asked.from, floor, end);
  const within = withinPeriod(period);
  const started = threads.filter((thread) => within(thread.occurredAt));
  const startedIds = new Set(started.map((thread) => thread.runId));
  const goals = input.goals.filter((goal) => startedIds.has(goal.runId));

  const memberWork = foldMemberWork(
    memberRunCells({
      threads,
      usage,
      toolCalls: [],
      calls: input.calls,
      stages: input.stages,
      goals,
      stageOwners: input.stageOwners,
      period,
    }),
  );
  const stats = foldTeamStats({ ...input, memberWork, period });
  const metrics = foldPeriodMetrics({
    runs: started,
    goals,
    threadOutcomes: input.threadOutcomes,
    toolCalls: [],
    stages: input.stages.filter((row) => within(row.occurredAt)),
    calls: input.calls.filter((row) => within(row.occurredAt)),
  });

  const totals = totalsByRun(usage, input.polledKinds);
  const perChatOf = (
    of: readonly ThreadLedgerRow[],
  ): TeamResultsWire['perChat'] => {
    const { costUsd, workedMs } = foldTeamPopulation(of, totals).perRun;
    return { costUsd, workedMs };
  };
  const before =
    asked.from === undefined || floor === null
      ? null
      : previousPeriod({ from: asked.from, to: end });

  const { step, days, endings } = columnsOf(input, period, usage, started);
  return {
    slug: input.slug,
    from: period.from.toISOString(),
    to: period.to.toISOString(),
    step,
    everRan: threads.length > 0,
    runs: stats.runs,
    costUsd: stats.costUsd,
    estimatedCostUsd: stats.estimatedCostUsd,
    turns: stats.turns,
    workedMs: stats.workedMs,
    measuredWorkedMs: stats.measuredWorkedMs,
    perChat: perChatOf(started),
    previous:
      before === null || floor!.getTime() > before.from.getTime()
        ? null
        : previousOf(input, before, perChatOf),
    endings,
    goals: metrics.goals,
    outcomes: stats.outcomes,
    stages: metrics.stages,
    calls: metrics.calls,
    toolCalls: input.toolCalls,
    days,
    byMember: stats.byMember.map((member): TeamResultsMemberWire => ({
      memberId: member.memberId,
      costUsd: member.costUsd,
      turns: member.turns,
      workedMs: member.workedMs,
      measuredWorkedMs: member.measuredWorkedMs,
      commits: member.commits,
      measuredRuns: member.work?.measuredRuns ?? 0,
      cleanRuns: member.work?.cleanRuns ?? 0,
      score: input.scores.get(member.memberId) ?? null,
    })),
    spenders: spendersOf(usage),
    countedSince: input.countedSince,
  };
}

export function earliestOf(
  threads: readonly ThreadLedgerRow[],
  usage: readonly TeamStatsUsageRow[],
): Date | null {
  let earliest: Date | null = null;
  for (const rows of [threads, usage]) {
    for (const { occurredAt } of rows) {
      if (earliest === null || occurredAt.getTime() < earliest.getTime()) {
        earliest = occurredAt;
      }
    }
  }
  return earliest;
}

function previousOf(
  { threads, outcomes }: TeamResultsInput,
  before: StatsPeriod,
  perChatOf: (of: readonly ThreadLedgerRow[]) => TeamResultsWire['perChat'],
): NonNullable<TeamResultsWire['previous']> {
  const within = withinPeriod(before);
  const started = threads.filter((thread) => within(thread.occurredAt));
  return {
    runs: started.length,
    perChat: perChatOf(started),
    firstTimeShare: foldOutcomes(
      outcomes.filter((outcome) => within(outcome.occurredAt)),
    ).firstTimeShare,
  };
}

/** The period's columns, a quiet one at zero, and how the chats begun in each ended. */
function columnsOf(
  input: TeamResultsInput,
  period: StatsPeriod,
  usage: readonly TeamStatsUsageRow[],
  started: readonly ThreadLedgerRow[],
): Pick<TeamResultsWire, 'step' | 'days' | 'endings'> {
  const within = withinPeriod(period);
  const { step, keys, keyOf } = periodSteps(period);
  const cells = foldTeamDays({
    threads: started,
    usage: usage.filter((row) => within(row.occurredAt)),
    outcomes: input.outcomes.filter((row) => within(row.occurredAt)),
    keyOf,
  });
  const kinds = outcomeKindsOf(
    started.map((thread) => thread.runId),
    input.goals,
    input.threadOutcomes,
  );
  const endings = noEndings();
  const endingsOf = new Map<string, ChatEndingsWire>();
  for (const { runId, occurredAt } of started) {
    const kind = kinds.get(runId);
    const ending =
      kind === undefined ? 'none' : kind === 'success' ? 'done' : kind;
    const key = keyOf(occurredAt);
    const own = endingsOf.get(key) ?? noEndings();
    endingsOf.set(key, own);
    own[ending] += 1;
    endings[ending] += 1;
  }
  return {
    step,
    endings,
    days:
      input.threads.length === 0
        ? []
        : keys.map((day) =>
            columnOf(
              day,
              cells.get(day) ?? emptyDayCell(),
              endingsOf.get(day) ?? noEndings(),
            ),
          ),
  };
}

function columnOf(
  day: string,
  cell: TeamDayCell,
  endings: ChatEndingsWire,
): TeamResultsDayWire {
  const { spend } = cell;
  const quiet = spend.turns === 0;
  return {
    day,
    runs: cell.runs,
    costUsd: quiet ? (spend.costUsd ?? 0) : spend.costUsd,
    estimatedCostUsd: spend.estimatedCostUsd,
    turns: spend.turns,
    workedMs: quiet ? (spend.workedMs ?? 0) : spend.workedMs,
    byMember: [...cell.byMember].map(([memberId, own]) => ({
      memberId,
      costUsd: own.costUsd,
      workedMs: own.workedMs,
    })),
    endings,
    outcomes: cell.outcomes,
  };
}

function noEndings(): ChatEndingsWire {
  return { done: 0, partial: 0, failed: 0, abandoned: 0, none: 0 };
}

function spendersOf(usage: readonly TeamStatsUsageRow[]): string[] {
  const spent = new Map<string, number>();
  for (const { memberId, costUsd } of usage) {
    if (memberId !== null) {
      spent.set(memberId, (spent.get(memberId) ?? 0) + (costUsd ?? 0));
    }
  }
  return [...spent]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([memberId]) => memberId);
}
