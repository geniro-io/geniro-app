import { formatTokens, formatUsd, markEstimate } from '../chats/agent-activity';
import { plural } from '../plural';
import type { DayPoint } from './chart-data';
import type { DayColumn } from './charts/day-plot';
import {
  durationAxisTicks,
  formatCount,
  formatCountAxis,
  formatDuration,
  formatDurationAxis,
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

/** The hero tiles, which pick the chart. Lines is picked beside Pull requests in the chart. */
export const HERO_METRIC_IDS = [
  'cost',
  'time',
  'threads',
  'pullRequests',
] as const satisfies readonly DailyMetricId[];

type TableColumn = DayColumn<DayPoint>;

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
  /** Whether Total is offered beside Per day. */
  running: boolean;
  /** The tooltip's figures line. */
  tip: (day: DayPoint) => string;
  /** The same data as a table: the columns after the Day. */
  table: readonly TableColumn[];
}

const chatsOf = (day: DayPoint): string =>
  plural(day.threadsCreated, 'chat', 'chats');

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
    title: 'Spent',
    hint: 'per day',
    axis: formatUsdAxis,
    ticks: 'auto',
    valueOf: (day) => day.costUsd,
    running: true,
    tip: (day) => `${spent(day)} · ${chatsOf(day)}`,
    table: [
      { header: 'Spent', cell: spent },
      { header: 'Chats', cell: (day) => formatCount(day.threadsCreated) },
      {
        header: 'Tokens',
        cell: (day) => orDash(day.totalTokens, formatTokens),
      },
    ],
  },
  time: {
    id: 'time',
    title: 'Worked',
    hint: 'per day',
    axis: formatDurationAxis,
    ticks: 'duration',
    valueOf: (day) => day.workedMs,
    running: false,
    tip: (day) => `${orDash(day.workedMs, formatDuration)} · ${chatsOf(day)}`,
    table: [
      {
        header: 'Worked',
        cell: (day) => orDash(day.workedMs, formatDuration),
      },
      { header: 'Chats', cell: (day) => formatCount(day.threadsCreated) },
    ],
  },
  threads: {
    id: 'threads',
    title: 'Chats',
    hint: 'started per day',
    axis: formatCountAxis,
    ticks: 'whole',
    valueOf: (day) => day.threadsCreated,
    running: false,
    tip: chatsOf,
    table: [
      { header: 'Chats', cell: (day) => formatCount(day.threadsCreated) },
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
    tip: (day) => plural(day.pullRequests, 'pull request', 'pull requests'),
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

/** The metric a tile or the chart's Lines switch names. */
export function dailyMetricOf(id: DailyMetricId): DailyMetric {
  return METRICS[id];
}

/** What Total's table says: the figure its line draws, through each day. */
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
