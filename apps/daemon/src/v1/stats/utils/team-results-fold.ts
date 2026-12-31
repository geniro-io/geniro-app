import type {
  CallLedgerRow,
  ChatEndingsWire,
  GoalLedgerRow,
  StageFiguresWire,
  StageLedgerRow,
  TeamResultsDayWire,
  TeamResultsMemberWire,
  TeamResultsStageWire,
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
  usageWithin,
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
import { localDateKey } from './usage-fold';

export interface TeamResultsInput
  extends
    Pick<
      TeamStatsInput,
      'slug' | 'threads' | 'usage' | 'wallTurns' | 'polledKinds' | 'outcomes'
    >,
    Pick<MemberRunsInput, 'stageOwners'> {
  /** Where the period asked for begins; without it, the whole history. */
  asked: Pick<Partial<StatsPeriod>, 'from'>;
  now: Date;
  goals: readonly GoalLedgerRow[];
  threadOutcomes: readonly ThreadOutcomeLedgerRow[];
  stages: readonly StageLedgerRow[];
  calls: readonly CallLedgerRow[];
  /** Finished tool calls of the period, of those the journal still holds. */
  toolCalls: number;
  /** Each member's commits of the period. */
  commits: ReadonlyMap<string, number>;
  /** Each member's newest analysis, whatever the period. */
  scores: TeamResultsWire['scores'];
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
  const period = coveredPeriod(asked, floor, input.now);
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
  const stages = input.stages.filter((row) => within(row.occurredAt));
  const calls = input.calls.filter((row) => within(row.occurredAt));
  const metrics = foldPeriodMetrics({
    runs: started,
    goals,
    threadOutcomes: input.threadOutcomes,
    toolCalls: [],
    stages,
    calls,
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
      : previousPeriod({ from: asked.from, to: input.now });

  const { step, days, endings } = columnsOf(input, period, usage, started);
  return {
    slug: input.slug,
    from: localDateKey(period.from),
    to: localDateKey(period.to),
    step,
    everRan: threads.length > 0,
    active:
      started.length > 0 ||
      usage.some(usageWithin(period)) ||
      stats.outcomes.total > 0 ||
      stages.length > 0 ||
      calls.length > 0 ||
      input.toolCalls > 0 ||
      input.commits.size > 0,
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
    stages: withReopenedShare(metrics.stages, input.stages, within),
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
    })),
    scores: input.scores,
    spenders: spendersOf(usage),
    countedSince: input.countedSince,
  };
}

/** What a team did from `asked` on, never before its first activity; a team with none covers what was asked. */
export function coveredPeriod(
  asked: Pick<Partial<StatsPeriod>, 'from'>,
  floor: Date | null,
  now: Date,
): StatsPeriod {
  return floor === null
    ? { from: asked.from ?? now, to: now }
    : clampedPeriod(asked.from, floor, now);
}

/** A stage completed or skipped in a chat, and whether that was undone since, whenever it was. */
export interface StageEnd {
  runId: string;
  stageId: string;
  at: Date;
  reopened: boolean;
}

export function stageEnds(rows: readonly StageLedgerRow[]): StageEnd[] {
  const ends: StageEnd[] = [];
  const last = new Map<string, StageEnd>();
  for (const row of [...rows].sort((a, b) => a.seq - b.seq)) {
    const { runId, stageId } = row;
    const key = `${runId}\u0000${stageId}`;
    if (row.action === 'complete' || row.action === 'skip') {
      const end = { runId, stageId, at: row.occurredAt, reopened: false };
      ends.push(end);
      last.set(key, end);
    } else if (row.action === 'reopen') {
      const end = last.get(key);
      if (end !== undefined) {
        end.reopened = true;
        last.delete(key);
      }
    }
  }
  return ends;
}

/** Each stage's completions and skips of the period that were undone since, over all of them. */
function withReopenedShare(
  stages: readonly StageFiguresWire[],
  rows: readonly StageLedgerRow[],
  within: (at: Date) => boolean,
): TeamResultsStageWire[] {
  const ends = stageEnds(rows).filter((end) => within(end.at));
  return stages.map((stage) => {
    const own = ends.filter((end) => end.stageId === stage.stageId);
    return {
      ...stage,
      reopenedShare:
        own.length === 0
          ? null
          : own.filter((end) => end.reopened).length / own.length,
    };
  });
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
    usage: usage.filter(usageWithin(period)),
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
