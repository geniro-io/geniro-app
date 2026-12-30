import type { ChatTotalsWire } from '../../agents/chat.types';
import { isTerminalRunStatus, type RunStatus } from '../../runs/runs.types';
import type {
  GoalLedgerRow,
  ImprovementCostWire,
  ImprovementMeasuresWire,
  ImprovementShareWire,
  RunOutcomeLedgerRow,
  StageLedgerRow,
  TeamImprovementsAppliedWire,
  TeamImprovementsWire,
  TeamRecommendationRow,
  ThreadLedgerRow,
} from '../stats.types';
import {
  periodSteps,
  previousPeriod,
  type StatsPeriod,
  withinPeriod,
} from './stats-period';
import { recommendationStatusOf } from './team-history-fold';
import {
  coveredPeriod,
  earliestOf,
  type StageEnd,
  stageEnds,
} from './team-results-fold';
import {
  foldOutcomes,
  isDecided,
  type TeamStatsUsageRow,
} from './team-stats-fold';
import { totalsByRun } from './team-versions-fold';
import { localDateKey } from './usage-fold';

/** Fewer than this in a period or in a before or after window say nothing yet. */
const FEW = 10;
const FEW_IN_A_WEEK = 5;
const WINDOW_DAYS = 30;

/** One analysis chat of a team that still exists. */
export interface TeamAnalysisChat {
  runId: string;
  startedAt: Date;
  status: RunStatus;
  archivedAt: Date | null;
  /** How many chats it was started on. */
  chats: number;
}

export interface TeamImprovementsInput {
  slug: string;
  base: TeamImprovementsWire['base'];
  /** Where the period asked for begins; without it, the whole history. */
  asked: Pick<Partial<StatsPeriod>, 'from'>;
  now: Date;
  /** Every chat of the team, a deleted one's row included. */
  threads: readonly ThreadLedgerRow[];
  usage: readonly TeamStatsUsageRow[];
  polledKinds: readonly string[];
  /** One row per pull request, its newest. */
  outcomes: readonly RunOutcomeLedgerRow[];
  /** One row per pull request that was ever accepted, the newest that says so. */
  accepted: readonly RunOutcomeLedgerRow[];
  stages: readonly StageLedgerRow[];
  goals: readonly GoalLedgerRow[];
  /** What was ever suggested about the team, or about the one it is based on. */
  recommendations: readonly TeamRecommendationRow[];
  /** The analyses of that team that still exist, newest first. */
  analyses: readonly TeamAnalysisChat[];
  /** When each analysis that ever filed a card started, a deleted one too. */
  analysisStarts: ReadonlyMap<string, Date>;
}

interface AcceptedChat {
  usd: number;
  accepted: number;
  estimated: boolean;
}

/** The rows a set of measures is taken over. */
interface Facts {
  outcomes: readonly RunOutcomeLedgerRow[];
  ends: readonly StageEnd[];
  goals: readonly GoalLedgerRow[];
  /** Of the chats whose spend is known, those with an accepted pull request. */
  accepted: readonly AcceptedChat[];
}

/** How a team's work goes over a period, what its newest analysis suggests and what the applied suggestions were followed by. */
export function foldTeamImprovements(
  input: TeamImprovementsInput,
): TeamImprovementsWire {
  const { threads, asked, now } = input;
  const floor = earliestOf(threads, input.usage);
  const period = coveredPeriod(asked, floor, now);
  const before =
    asked.from === undefined || floor === null
      ? null
      : previousPeriod({ from: asked.from, to: now });

  const ends = stageEnds(input.stages);
  const accepted = acceptedChats(
    input.accepted,
    totalsByRun(input.usage, input.polledKinds),
  );
  const startedAt = new Map(
    threads.map((thread) => [thread.runId, thread.occurredAt]),
  );
  /** Pull requests and stages by their own day, spend and goals by the start of their chat. */
  const factsOf = (holds: (at: Date) => boolean): Facts => {
    const started = (runId: string): boolean => {
      const at = startedAt.get(runId);
      return at !== undefined && holds(at);
    };
    return {
      outcomes: input.outcomes.filter((row) => holds(row.occurredAt)),
      ends: ends.filter((row) => holds(row.at)),
      goals: input.goals.filter((row) => started(row.runId)),
      accepted: [...accepted]
        .filter(([runId]) => started(runId))
        .map(([, chat]) => chat),
    };
  };
  const factsOfChats = (runIds: ReadonlySet<string>): Facts => ({
    outcomes: input.outcomes.filter((row) => runIds.has(row.runId)),
    ends: ends.filter((row) => runIds.has(row.runId)),
    goals: input.goals.filter((row) => runIds.has(row.runId)),
    accepted: [...accepted]
      .filter(([runId]) => runIds.has(runId))
      .map(([, chat]) => chat),
  });

  const { analysis, suggestions, lastFiledAt: since } = suggestedBy(input);
  const chatsSince = new Set(
    threads
      .filter(
        (thread) =>
          since === null || thread.occurredAt.getTime() > since.getTime(),
      )
      .map((thread) => thread.runId),
  );
  return {
    slug: input.slug,
    base: input.base,
    from: localDateKey(period.from),
    to: localDateKey(period.to),
    everRan: threads.length > 0,
    now: measuresOf(factsOf(withinPeriod(period)), FEW),
    previous:
      before === null || floor!.getTime() > before.from.getTime()
        ? null
        : measuresOf(factsOf(withinPeriod(before)), FEW),
    weeks: threads.length === 0 ? [] : weeksOf(period, now, factsOf),
    analysis,
    suggestions,
    since: {
      at: since?.toISOString() ?? null,
      chats: chatsSince.size,
      sentBack: foldOutcomes(factsOfChats(chatsSince).outcomes).sentBackOnce,
    },
    applied: appliedDays(input, factsOfChats),
  };
}

function weeksOf(
  period: StatsPeriod,
  now: Date,
  factsOf: (holds: (at: Date) => boolean) => Facts,
): TeamImprovementsWire['weeks'] {
  const within = withinPeriod(period);
  const { keys, keyOf } = periodSteps(period, 'week');
  const current = localDateKey(now);
  return keys.map((week) => ({
    week,
    over: nextMonday(week) <= current,
    ...measuresOf(
      factsOf((at) => within(at) && keyOf(at) === week),
      FEW_IN_A_WEEK,
    ),
  }));
}

/** The first day after the week `day` is in. */
function nextMonday(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const at = new Date(year!, month! - 1, date);
  at.setDate(at.getDate() + ((8 - at.getDay()) % 7 || 7));
  return localDateKey(at);
}

function measuresOf(facts: Facts, few: number): ImprovementMeasuresWire {
  const checked = facts.goals.filter(
    (goal) =>
      Boolean(goal.checkSince) &&
      (goal.status === 'achieved' || goal.status === 'not_achieved'),
  );
  return {
    sentBack: sentBackShare(facts.outcomes, few),
    reopened: shareOf(
      facts.ends.filter((end) => end.reopened).length,
      facts.ends.length,
      few,
    ),
    cost: costOf(facts.accepted, few),
    proven: shareOf(
      checked.filter(
        (goal) =>
          goal.status === 'achieved' &&
          (goal.closedBy === 'geniro' || goal.closedBy === 'user'),
      ).length,
      checked.length,
      few,
    ),
  };
}

function shareOf(
  part: number,
  whole: number,
  few: number,
): ImprovementShareWire {
  return {
    part,
    whole,
    value: whole === 0 ? null : part / whole,
    few: whole < few,
  };
}

/** The other side of the share accepted the first time, over the same pull requests. */
function sentBackShare(
  outcomes: readonly RunOutcomeLedgerRow[],
  few: number,
): ImprovementShareWire {
  const decided = outcomes.filter(isDecided);
  return shareOf(foldOutcomes(decided).sentBackOnce, decided.length, few);
}

function costOf(
  chats: readonly AcceptedChat[],
  few: number,
): ImprovementCostWire {
  const usd = chats.reduce((sum, chat) => sum + chat.usd, 0);
  const accepted = chats.reduce((sum, chat) => sum + chat.accepted, 0);
  return {
    usd,
    accepted,
    value: accepted === 0 ? null : usd / accepted,
    estimated: chats.some((chat) => chat.estimated),
    few: accepted < few,
  };
}

/** Each chat's accepted pull requests and all it cost; a chat without a price is left out with them. */
function acceptedChats(
  outcomes: readonly RunOutcomeLedgerRow[],
  totals: ReadonlyMap<string, ChatTotalsWire>,
): Map<string, AcceptedChat> {
  const chats = new Map<string, AcceptedChat>();
  for (const { runId } of outcomes) {
    const spend = totals.get(runId);
    if (!spend || spend.costUsd === null) {
      continue;
    }
    chats.set(runId, {
      usd: spend.costUsd,
      accepted: (chats.get(runId)?.accepted ?? 0) + 1,
      estimated: (spend.estimatedCostUsd ?? 0) > 0,
    });
  }
  return chats;
}

const cardKeyOf = (row: TeamRecommendationRow): string =>
  JSON.stringify([row.chatRunId, row.cardSeq]);

/** The items of the card filed last among these; none without a card. */
function lastCardOf(
  filed: readonly TeamRecommendationRow[],
): TeamRecommendationRow[] {
  const last = filed.reduce<TeamRecommendationRow | null>(
    (newest, row) =>
      newest === null || row.filedAt.getTime() >= newest.filedAt.getTime()
        ? row
        : newest,
    null,
  );
  return last === null
    ? []
    : filed.filter((row) => cardKeyOf(row) === cardKeyOf(last));
}

/**
 * Where the team's newest analysis stands and what on its card still waits for
 * an answer. An earlier analysis continued since files a later card and takes
 * nothing from the newest one's, deleted or not; one started after it and
 * deleted since still ends its card.
 */
export function suggestedBy({
  recommendations,
  analyses,
  analysisStarts,
}: Pick<
  TeamImprovementsInput,
  'recommendations' | 'analyses' | 'analysisStarts'
>): Pick<TeamImprovementsWire, 'analysis' | 'suggestions'> & {
  /** When any analysis, a deleted one too, last filed a card. */
  lastFiledAt: Date | null;
} {
  const filed = recommendations.filter((row) => row.chatKind === 'analysis');
  const lastFiledAt = lastCardOf(filed)[0]?.filedAt ?? null;
  const newest = analyses[0] ?? null;
  const card = lastCardOf(
    filed.filter((row) => row.chatRunId === newest?.runId),
  );
  const cardAt = card[0]?.filedAt ?? null;
  const live = new Set(analyses.map((chat) => chat.runId));
  const followed = [...analysisStarts].some(
    ([runId, startedAt]) =>
      newest !== null &&
      !live.has(runId) &&
      startedAt.getTime() > newest.startedAt.getTime(),
  );
  const cardApplied = card.some((row) => row.selectedAt !== null);
  const waiting = card.filter(
    (row) => recommendationStatusOf(row, !followed, cardApplied) === 'open',
  );
  const running =
    newest !== null && !isTerminalRunStatus(newest.status) && !cardApplied;
  return {
    analysis: {
      state: running
        ? 'running'
        : waiting.length > 0
          ? 'waiting'
          : lastFiledAt === null
            ? 'none'
            : 'idle',
      runId: newest?.runId ?? null,
      archivedAt: newest?.archivedAt?.toISOString() ?? null,
      chats: newest?.chats ?? 0,
      at: cardAt?.toISOString() ?? null,
    },
    suggestions: running
      ? []
      : waiting.map((row) => ({
          itemId: row.itemId,
          title: row.title,
          target: row.target,
          expected: row.expectedOutcome,
        })),
    lastFiledAt,
  };
}

interface AppliedDay {
  day: string;
  /** The first and the last press that changed the team; one that only filed tasks changed nothing in it. */
  first: number;
  last: number;
  items: TeamRecommendationRow[];
}

/** The days suggestions were applied on, newest first, each with the chats before it and after it. */
function appliedDays(
  { recommendations, analyses, threads, now }: TeamImprovementsInput,
  factsOfChats: (runIds: ReadonlySet<string>) => Facts,
): TeamImprovementsAppliedWire[] {
  const cards = new Map<string, TeamRecommendationRow[]>();
  for (const row of recommendations) {
    if (row.chatKind === 'analysis') {
      const key = cardKeyOf(row);
      cards.set(key, [...(cards.get(key) ?? []), row]);
    }
  }
  const presses = [...cards.values()]
    .flatMap((items) => {
      const pressed = items.flatMap(({ selectedAt }) =>
        selectedAt === null ? [] : [selectedAt.getTime()],
      );
      return pressed.length > 0 && items.some(isApplied)
        ? [
            {
              at: Math.min(...pressed),
              items,
              changed: items.some((item) => isApplied(item) && !isTask(item)),
            },
          ]
        : [];
    })
    .sort((a, b) => a.at - b.at);
  const byDay = new Map<string, AppliedDay>();
  for (const { at, items, changed } of presses) {
    const day = localDateKey(new Date(at));
    const own = byDay.get(day) ?? {
      day,
      first: Number.POSITIVE_INFINITY,
      last: Number.NEGATIVE_INFINITY,
      items: [],
    };
    byDay.set(day, own);
    own.items.push(...items);
    if (changed) {
      own.first = Math.min(own.first, at);
      own.last = Math.max(own.last, at);
    }
  }
  const days = [...byDay.values()].filter(({ last }) => Number.isFinite(last));

  /** The chats these came from, the last started first, those deleted since after them. */
  const chatsOf = (items: readonly TeamRecommendationRow[]) => {
    const from = new Set(items.map((item) => item.chatRunId));
    const live = analyses.filter((chat) => from.delete(chat.runId));
    return [
      ...live.map(({ runId, archivedAt }) => ({
        runId,
        gone: false,
        archivedAt: archivedAt?.toISOString() ?? null,
      })),
      ...[...from].map((runId) => ({ runId, gone: true, archivedAt: null })),
    ];
  };
  const chatsIn = (from: number, to: number): ThreadLedgerRow[] => {
    const holds = withinPeriod({ from: new Date(from), to: new Date(to) });
    return threads.filter((thread) => holds(thread.occurredAt));
  };
  const windowOf = (chats: readonly ThreadLedgerRow[]) => ({
    chats: chats.length,
    ...measuresOf(
      factsOfChats(new Set(chats.map((thread) => thread.runId))),
      FEW,
    ),
  });
  return days
    .map(({ day, first, last, items }, index) => {
      const before = chatsIn(
        Math.max(
          days[index - 1]?.last ?? Number.NEGATIVE_INFINITY,
          daysFrom(first, -WINDOW_DAYS),
        ),
        first,
      );
      const until = Math.min(
        days[index + 1]?.first ?? Number.POSITIVE_INFINITY,
        daysFrom(last, WINDOW_DAYS),
      );
      const after = chatsIn(last, Math.min(until, now.getTime()));
      const suggestions = items.filter((item) => !isTask(item));
      const applied = suggestions.filter(isApplied);
      const versions = new Set(
        after.flatMap(({ version }) => (version === null ? [] : [version])),
      );
      return {
        day,
        chats: chatsOf(applied),
        applied: applied.length,
        offered: suggestions.length,
        tasks: items.filter((item) => isTask(item) && isApplied(item)).length,
        titles: applied.map((item) => item.title),
        before: windowOf(before),
        after: windowOf(after),
        enough: before.length >= FEW && after.length >= FEW,
        open: until > now.getTime(),
        versions: versions.size,
      };
    })
    .reverse();
}

function isApplied(row: TeamRecommendationRow): boolean {
  return row.outcome === 'applied';
}

/** Applied as a card on another project's board, not as a change of the team. */
function isTask(row: TeamRecommendationRow): boolean {
  return row.target === 'external';
}

function daysFrom(at: number, days: number): number {
  const moved = new Date(at);
  moved.setDate(moved.getDate() + days);
  return moved.getTime();
}
