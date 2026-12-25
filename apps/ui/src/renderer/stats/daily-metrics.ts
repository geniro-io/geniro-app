import { formatTokens, formatUsd, markEstimate } from '../chats/agent-activity';
import { plural } from '../plural';
import type { DayPoint } from './chart-data';
import {
  durationAxisTicks,
  formatCount,
  formatCountAxis,
  formatDuration,
  formatLineCount,
  formatUsdAxis,
  NOT_MEASURED,
} from './stats-format';

/** What the chart draws; the first four are the hero tiles, in their order. */
export const DAILY_METRIC_IDS = [
  'cost',
  'time',
  'threads',
  'pullRequests',
  'lines',
] as const;

export type DailyMetricId = (typeof DAILY_METRIC_IDS)[number];

/** The hero tiles, which pick the chart. Lines is picked from the line of the rest. */
export const HERO_METRIC_IDS = [
  'cost',
  'time',
  'threads',
  'pullRequests',
] as const satisfies readonly DailyMetricId[];

export interface TableColumn {
  header: string;
  cell: (day: DayPoint) => string;
}

export interface DailyMetric {
  id: DailyMetricId;
  /** The chart block's title. */
  title: string;
  /** What each column is, beside the title. */
  hint: string;
  /** The axis tick format, in this metric's own unit. */
  axis: (value: number) => string;
  /** `whole` ticks only on whole numbers, `duration` on whole minutes or hours. */
  ticks: 'auto' | 'whole' | 'duration';
  /** A column's height, null for a day nobody measured. */
  valueOf: (day: DayPoint) => number | null;
  /** Whether Running total is offered. */
  running: boolean;
  /** The tooltip's figures line. */
  tip: (day: DayPoint) => string;
  /** The same data as a table: the columns after the Day. */
  table: readonly TableColumn[];
}

const threadsOf = (day: DayPoint): string =>
  plural(day.threadsCreated, 'thread', 'threads', formatCount);

const orDash = (value: number | null, format: (value: number) => string) =>
  value === null ? NOT_MEASURED : format(value);

function spent(day: DayPoint): string {
  return day.costUsd === null
    ? NOT_MEASURED
    : markEstimate(formatUsd(day.costUsd), day.estimatedCostUsd);
}

function lineFigure(
  day: DayPoint,
  value: number | null,
  direction: 'added' | 'removed',
): string {
  return value === null
    ? NOT_MEASURED
    : `${day.linesPartial ? 'at least ' : ''}${formatLineCount(value, direction)}`;
}

const METRICS: Record<DailyMetricId, DailyMetric> = {
  cost: {
    id: 'cost',
    title: 'Spend',
    hint: 'per day',
    axis: formatUsdAxis,
    ticks: 'auto',
    valueOf: (day) => day.costUsd,
    running: true,
    tip: (day) => `${spent(day)} · ${threadsOf(day)}`,
    table: [
      { header: 'Spent', cell: spent },
      { header: 'Threads', cell: (day) => formatCount(day.threadsCreated) },
      {
        header: 'Tokens',
        cell: (day) => orDash(day.totalTokens, formatTokens),
      },
    ],
  },
  time: {
    id: 'time',
    title: 'Agent time',
    hint: 'per day',
    axis: formatDuration,
    ticks: 'duration',
    valueOf: (day) => day.workedMs,
    running: false,
    tip: (day) => `${orDash(day.workedMs, formatDuration)} · ${threadsOf(day)}`,
    table: [
      {
        header: 'Agent time',
        cell: (day) => orDash(day.workedMs, formatDuration),
      },
      { header: 'Threads', cell: (day) => formatCount(day.threadsCreated) },
    ],
  },
  threads: {
    id: 'threads',
    title: 'Threads',
    hint: 'started per day',
    axis: formatCountAxis,
    ticks: 'whole',
    valueOf: (day) => day.threadsCreated,
    running: false,
    tip: threadsOf,
    table: [
      { header: 'Threads', cell: (day) => formatCount(day.threadsCreated) },
    ],
  },
  pullRequests: {
    id: 'pullRequests',
    title: 'Pull requests',
    hint: 'per day',
    axis: formatCountAxis,
    ticks: 'whole',
    valueOf: (day) => day.pullRequests,
    running: false,
    tip: (day) =>
      plural(day.pullRequests, 'pull request', 'pull requests', formatCount),
    table: [
      {
        header: 'Pull requests',
        cell: (day) => formatCount(day.pullRequests),
      },
    ],
  },
  lines: {
    id: 'lines',
    title: 'Lines',
    hint: 'added above the line, removed below it',
    axis: formatCountAxis,
    ticks: 'whole',
    valueOf: (day) => day.linesAdded,
    running: false,
    tip: (day) =>
      `${lineFigure(day, day.linesAdded, 'added')} ${lineFigure(day, day.linesRemoved, 'removed')}`,
    table: [
      {
        header: 'Added',
        cell: (day) => lineFigure(day, day.linesAdded, 'added'),
      },
      {
        header: 'Removed',
        cell: (day) => lineFigure(day, day.linesRemoved, 'removed'),
      },
    ],
  },
};

/** The metric a tile or the Lines figure names. */
export function dailyMetricOf(id: DailyMetricId): DailyMetric {
  return METRICS[id];
}

/** What Running total's table says: the figure its line draws, through each day. */
export const RUNNING_TOTAL_TABLE: readonly TableColumn[] = [
  {
    header: 'Total so far',
    cell: (day) =>
      markEstimate(formatUsd(day.cumulativeUsd), day.cumulativeEstimatedUsd),
  },
];

/** The tokens chart's own figures: input under output, per day. */
export const TOKENS_TABLE: readonly TableColumn[] = [
  { header: 'In', cell: (day) => orDash(day.inputTokens, formatTokens) },
  { header: 'Out', cell: (day) => orDash(day.outputTokens, formatTokens) },
];

export function tokensTip(day: DayPoint): string {
  return `In ${orDash(day.inputTokens, formatTokens)} · Out ${orDash(day.outputTokens, formatTokens)}`;
}

/**
 * The ticks of a value axis, from zero to a rounded top, and the largest value
 * any day reached. `intervals` is how many gridlines' worth the axis spans.
 */
export function valueTicks(
  max: number,
  kind: DailyMetric['ticks'],
  intervals = 3,
): number[] {
  if (!(max > 0)) {
    return [0, 1];
  }
  if (kind === 'duration') {
    return durationAxisTicks(max) ?? [0, max];
  }
  const exponent = Math.floor(Math.log10(max / intervals));
  const base = 10 ** exponent;
  const step =
    [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]
      .map((factor) => factor * base)
      .find(
        (candidate) =>
          candidate * intervals >= max &&
          (kind !== 'whole' || Number.isInteger(candidate)),
      ) ?? Math.ceil(max / intervals);
  const count = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}
