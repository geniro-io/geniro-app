import { Table2 } from 'lucide-react';
import { useState } from 'react';

import {
  formatTokens,
  formatUsd,
  markEstimate,
} from '../../chats/agent-activity';
import { EmptyState } from '../../components/empty-state';
import { FigureBlock } from '../../components/figure-block';
import { type FigureColumn, FigureTable } from '../../components/figure-table';
import { HelpHint } from '../../components/help-hint';
import { useShowAll } from '../../components/show-all';
import { Button } from '../../components/ui/button';
import { SegmentedControl } from '../../components/ui/segmented-control';
import { PHONE_TOUCH_REACH_CLASS } from '../../components/ui/touch-reach';
import { cn } from '../../components/ui/utils';
import { useNarrowViewport } from '../../components/use-narrow-viewport';
import type { DayPoint } from '../chart-data';
import {
  type DailyMetricId,
  dailyMetricOf,
  RUNNING_TOTAL_TABLE,
  type TableColumn,
  TOKENS_TABLE,
  tokensTip,
  valueTicks,
} from '../daily-metrics';
import { SERIES, SINGLE_SERIES } from './chart-theme';

const PLOT_HEIGHT = 'h-[190px] max-sm:h-[150px]';
const TABLE_ROWS = 4;
const X_LABELS = 5;
const PHONE_X_LABELS = 3;

type Mode = 'day' | 'total';

/** The days' x labels: up to `most`, the first and last always among them. */
function labelIndexes(count: number, most: number): number[] {
  if (count <= most) {
    return Array.from({ length: count }, (_, index) => index);
  }
  const indexes = Array.from({ length: most }, (_, step) =>
    Math.round((step * (count - 1)) / (most - 1)),
  );
  return [...new Set(indexes)];
}

/** The gaps between a long period's days would alone be wider than the plot and push every column out of it. */
function columnGap(count: number): string {
  return count <= 45 ? 'gap-[2px]' : count <= 120 ? 'gap-px' : 'gap-0';
}

/** The largest value a series reaches, or null when no day measured it. */
export function seriesMax(
  days: readonly DayPoint[],
  valueOf: (day: DayPoint) => number | null,
): number | null {
  let max: number | null = null;
  for (const day of days) {
    const value = valueOf(day);
    if (value !== null && (max === null || value > max)) {
      max = value;
    }
  }
  return max;
}

function Tip({
  day,
  line,
  index,
  count,
  bottom,
}: {
  day: DayPoint;
  line: string;
  index: number;
  count: number;
  bottom: string;
}): React.JSX.Element {
  return (
    <div
      role="tooltip"
      data-slot="daily-tip"
      style={{ bottom }}
      className={cn(
        'pointer-events-none absolute z-[3] hidden rounded-[7px] border border-border/60 bg-popover px-[9px] py-[6px] text-[12px] leading-[1.5] whitespace-nowrap text-muted-foreground shadow-panel-lg group-hover/col:block group-focus/col:block max-sm:text-[13px]',
        index < 3
          ? 'left-0'
          : index >= count - 3
            ? 'right-0'
            : 'left-1/2 -translate-x-1/2',
      )}>
      <b className="block font-medium text-foreground">{day.label}</b>
      {line}
    </div>
  );
}

function Column({
  day,
  line,
  index,
  count,
  tipBottom,
  className,
  children,
}: {
  day: DayPoint;
  line: string;
  index: number;
  count: number;
  tipBottom: string;
  className?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="daily-column"
      data-day={day.date}
      // Focusable by a tap, so a phone, which has no hover, shows the day's figures.
      tabIndex={-1}
      className={cn(
        'group/col relative flex h-full max-w-[24px] min-w-0 flex-1 flex-col outline-none',
        className,
      )}>
      {children}
      <Tip
        day={day}
        line={line}
        index={index}
        count={count}
        bottom={tipBottom}
      />
    </div>
  );
}

function Bar({
  height,
  color,
  hovered,
  className,
}: {
  height: number;
  color: string;
  /** The colour the bar takes while its column is hovered. */
  hovered?: string;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      data-slot="daily-bar"
      style={
        {
          height: `${height}%`,
          '--bar': color,
          '--bar-hovered': hovered,
        } as React.CSSProperties
      }
      className={cn(
        'bg-[var(--bar)] transition-colors duration-fast ease-standard',
        height > 0 && 'min-h-[2px]',
        hovered !== undefined &&
          'group-hover/col:bg-[var(--bar-hovered)] group-focus/col:bg-[var(--bar-hovered)]',
        className,
      )}
    />
  );
}

/**
 * The plot: value labels at the left, solid hairline gridlines at every tick,
 * the columns, and up to five day labels under it. `ticks` run ascending; the
 * top one is the plot's top, the bottom one (zero, or the negative end of a
 * mirrored plot) its floor.
 */
function Plot({
  label,
  days,
  ticks,
  format,
  mirror = false,
  children,
}: {
  label: string;
  days: readonly DayPoint[];
  ticks: readonly number[];
  format: (value: number) => string;
  mirror?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const low = ticks[0] ?? 0;
  const high = ticks[ticks.length - 1] ?? 1;
  const at = (value: number): number => ((value - low) / (high - low)) * 100;
  const phone = useNarrowViewport();
  const labelled = new Set(
    labelIndexes(days.length, phone ? PHONE_X_LABELS : X_LABELS),
  );
  const labelOf = (tick: number): string =>
    !mirror || tick === 0
      ? format(tick)
      : tick > 0
        ? `+${format(tick)}`
        : `−${format(-tick)}`;
  return (
    <div className="grid grid-cols-[40px_minmax(0,1fr)] gap-x-[8px] max-sm:grid-cols-[44px_minmax(0,1fr)]">
      <div className={cn('relative', PLOT_HEIGHT)} aria-hidden="true">
        {ticks.map((tick) => (
          <span
            key={tick}
            style={{ bottom: `${at(tick)}%` }}
            className="absolute right-0 translate-y-1/2 text-[12px] leading-none text-hint tabular-nums max-sm:text-[13px]">
            {labelOf(tick)}
          </span>
        ))}
      </div>
      <div
        role="img"
        aria-label={label}
        className={cn(
          'relative',
          PLOT_HEIGHT,
          !mirror && 'border-b border-border',
        )}>
        {ticks.map((tick) =>
          !mirror && tick === low ? null : (
            <i
              key={tick}
              data-slot="gridline"
              style={{ bottom: `${at(tick)}%` }}
              className={cn(
                'absolute right-0 left-0 h-px bg-border',
                !(mirror && tick === 0) && 'opacity-60',
              )}
            />
          ),
        )}
        {children}
      </div>
      <span />
      <div
        data-slot="day-labels"
        className={cn(
          'flex justify-between pt-[5px] text-[12px] text-hint tabular-nums max-sm:text-[13px]',
          columnGap(days.length),
        )}>
        {days.map((day, index) => (
          <span
            key={day.date}
            className="relative h-[1lh] max-w-[24px] min-w-0 flex-1">
            {labelled.has(index) ? (
              <span
                className={cn(
                  'absolute top-0 whitespace-nowrap',
                  index === 0
                    ? 'left-0'
                    : index === days.length - 1
                      ? 'right-0'
                      : 'left-1/2 -translate-x-1/2',
                )}>
                {day.label}
              </span>
            ) : null}
          </span>
        ))}
      </div>
    </div>
  );
}

function mirroredTicks(max: number): number[] {
  const top = valueTicks(max, 'whole', 1)[1] ?? 1;
  return [-top, 0, top];
}

const COLUMNS = 'absolute inset-0 flex items-end justify-between';

function RunningTotal({
  days,
  ticks,
  color,
}: {
  days: readonly DayPoint[];
  ticks: readonly number[];
  color: string;
}): React.JSX.Element {
  const width = 1000;
  const height = 180;
  const top = ticks[ticks.length - 1] ?? 1;
  const oneDay = days.length < 2;
  const points = days.map((day, index) => ({
    x: oneDay ? 0 : Math.round((index / (days.length - 1)) * width),
    y: Math.round(height - (day.cumulativeUsd / top) * height),
  }));
  const line = points.map((point) => `${point.x},${point.y}`).join(' ');
  const last = points[points.length - 1];
  const final = days[days.length - 1];
  return (
    <div data-slot="running-total" className="absolute inset-0">
      {oneDay ? null : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          className="absolute inset-0 h-full w-full overflow-visible">
          <polygon
            points={`0,${height} ${line} ${width},${height}`}
            fill={color}
            opacity={0.1}
          />
          <polyline
            points={line}
            fill="none"
            stroke={color}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      )}
      {last === undefined || final === undefined ? null : (
        <>
          <span
            aria-hidden="true"
            data-slot="running-total-end"
            style={{ top: `${(last.y / height) * 100}%` }}
            className={cn(
              'absolute size-[8px] -translate-y-1/2 rounded-full bg-foreground shadow-[0_0_0_2px_var(--color-card)]',
              oneDay ? 'left-[8px]' : '-right-[4px]',
            )}
          />
          <span
            data-slot="running-total-label"
            style={{
              top: oneDay
                ? `${(last.y / height) * 100}%`
                : `calc(${(last.y / height) * 100}% - 22px)`,
            }}
            className={cn(
              'absolute text-[12px] font-medium text-foreground tabular-nums max-sm:text-[13px]',
              oneDay ? 'left-[24px] -translate-y-1/2' : 'right-[10px]',
            )}>
            {markEstimate(
              formatUsd(final.cumulativeUsd),
              final.cumulativeEstimatedUsd,
            )}
          </span>
        </>
      )}
    </div>
  );
}

function TableButton({
  pressed,
  onToggle,
}: {
  pressed: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Show as a table"
      title="Show as a table"
      aria-pressed={pressed}
      className={cn(
        PHONE_TOUCH_REACH_CLASS,
        pressed && 'bg-accent text-foreground',
      )}
      onClick={onToggle}>
      <Table2 aria-hidden="true" />
    </Button>
  );
}

function DayTable({
  days,
  columns,
  ariaLabel,
}: {
  days: readonly DayPoint[];
  columns: readonly TableColumn[];
  ariaLabel: string;
}): React.JSX.Element {
  const newestFirst = [...days].reverse();
  const { shown, expanded, setExpanded } = useShowAll(newestFirst, TABLE_ROWS);
  const cells: FigureColumn<DayPoint>[] = [
    { header: 'Day', cell: (day) => day.label },
    ...columns.map((column): FigureColumn<DayPoint> => ({
      header: column.header,
      align: 'end',
      cell: column.cell,
    })),
  ];
  return (
    <>
      <FigureTable
        emptyLabel=""
        ariaLabel={ariaLabel}
        template={`minmax(0,1fr) repeat(${columns.length}, 80px)`}
        columns={cells}
        rows={shown}
        rowKey={(day) => day.date}
      />
      {days.length > TABLE_ROWS ? (
        <div className="pt-[8px]">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-slot="show-all"
            aria-expanded={expanded}
            className="text-muted-foreground"
            onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show fewer' : `Show all ${days.length}`}
          </Button>
        </div>
      ) : null}
    </>
  );
}

const LINES_HINT =
  "Lines added and removed in the repositories your chats work in, measured after every finished reply against the commit the repository's first measured chat started from. Chats in one repository and branch share one count, whichever folder of it they work in, so work two chats did is counted once, and commits a pull brought in count too. A repository's first measurement counts all its changes so far, on the day it was taken.";

/**
 * The chart block of the figure a tile picked: one column per day in one ink,
 * the hovered one in the primary tone, a tooltip with the day and its figures,
 * and the same data as a table behind the corner button. Spend alone offers
 * Total; the pull requests' chart switches to the lines beside them. A day
 * nobody measured has no column, never a zero one.
 */
export function DailyChartCard({
  days,
  metric,
  onMetric,
  linesMeasured,
}: {
  days: readonly DayPoint[];
  metric: DailyMetricId;
  onMetric: (metric: DailyMetricId) => void;
  /** Whether the period measured any lines, which the pull requests' chart can then draw. */
  linesMeasured: boolean;
}): React.JSX.Element {
  const spec = dailyMetricOf(metric);
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [pickedMode, setMode] = useState<Mode>('day');
  const mode: Mode = spec.running ? pickedMode : 'day';
  const mirror = metric === 'lines';
  const max = mirror
    ? seriesMax(days, (day) =>
        day.linesAdded === null && day.linesRemoved === null
          ? null
          : Math.max(day.linesAdded ?? 0, day.linesRemoved ?? 0),
      )
    : seriesMax(days, spec.valueOf);
  const total = mode === 'total';
  const ticks = total
    ? seriesMax(days, spec.valueOf) === null
      ? null
      : valueTicks(days[days.length - 1]?.cumulativeUsd ?? 0, spec.ticks)
    : max === null
      ? null
      : mirror
        ? mirroredTicks(max)
        : valueTicks(max, spec.ticks);
  const caption = total ? 'running total' : spec.hint;
  const linesSwitch =
    linesMeasured && (metric === 'pullRequests' || mirror) ? (
      <SegmentedControl
        ariaLabel="Figure"
        className="max-sm:[&_button]:text-[13px]"
        options={[
          { id: 'pullRequests', label: 'Pull requests' },
          { id: 'lines', label: 'Lines' },
        ]}
        value={mirror ? 'lines' : 'pullRequests'}
        onSelect={onMetric}
      />
    ) : undefined;
  const control = (
    <>
      {spec.running ? (
        <SegmentedControl
          ariaLabel="Chart mode"
          className="max-sm:[&_button]:text-[13px]"
          options={[
            { id: 'day', label: 'Per day' },
            { id: 'total', label: 'Total' },
          ]}
          value={mode}
          onSelect={setMode}
        />
      ) : null}
      <TableButton
        pressed={view === 'table'}
        onToggle={() => setView(view === 'table' ? 'chart' : 'table')}
      />
    </>
  );
  return (
    <FigureBlock
      title={spec.title}
      titleControl={linesSwitch}
      help={
        mirror ? (
          <HelpHint subject="Lines" reach="past">
            <p>Added above the line, removed below it.</p>
            <p>{LINES_HINT}</p>
          </HelpHint>
        ) : undefined
      }
      hint={spec.running || linesSwitch !== undefined ? undefined : spec.hint}
      control={control}
      className="min-h-[258px]">
      {view === 'table' && !(total && ticks === null) ? (
        <DayTable
          days={days}
          columns={total ? RUNNING_TOTAL_TABLE : spec.table}
          ariaLabel={`${spec.title} ${total ? 'running total' : 'per day'}`}
        />
      ) : ticks === null ? (
        <EmptyState
          data-slot="daily-chart-empty"
          className={cn('h-auto', PLOT_HEIGHT)}>
          Nothing measured in this period.
        </EmptyState>
      ) : (
        <Plot
          label={`${spec.title} ${caption}`}
          days={days}
          ticks={ticks}
          format={spec.axis}
          mirror={mirror}>
          {total ? (
            <RunningTotal days={days} ticks={ticks} color={SINGLE_SERIES.bar} />
          ) : mirror ? (
            <div
              className={cn(COLUMNS, columnGap(days.length), 'items-stretch')}>
              {days.map((day, index) => {
                const top = ticks[2] ?? 1;
                const added = ((day.linesAdded ?? 0) / top) * 50;
                const removed = ((day.linesRemoved ?? 0) / top) * 50;
                return (
                  <Column
                    key={day.date}
                    day={day}
                    line={spec.tip(day)}
                    index={index}
                    count={days.length}
                    tipBottom={`calc(${50 + added}% + 8px)`}>
                    <div className="flex h-1/2 flex-col justify-end">
                      {day.linesAdded === null ? null : (
                        <Bar
                          height={(added / 50) * 100}
                          color={SINGLE_SERIES.bar}
                          hovered={SINGLE_SERIES.hovered}
                          className="rounded-t-[4px]"
                        />
                      )}
                    </div>
                    <div className="flex h-1/2 flex-col justify-start">
                      {day.linesRemoved === null ? null : (
                        <Bar
                          height={(removed / 50) * 100}
                          color={SINGLE_SERIES.bar}
                          hovered={SINGLE_SERIES.hovered}
                          className="rounded-b-[4px]"
                        />
                      )}
                    </div>
                  </Column>
                );
              })}
            </div>
          ) : (
            <div className={cn(COLUMNS, columnGap(days.length))}>
              {days.map((day, index) => {
                const value = spec.valueOf(day);
                const top = ticks[ticks.length - 1] ?? 1;
                const height = value === null ? 0 : (value / top) * 100;
                return (
                  <Column
                    key={day.date}
                    day={day}
                    line={spec.tip(day)}
                    index={index}
                    count={days.length}
                    tipBottom={`calc(${height}% + 8px)`}
                    className="justify-end">
                    {value === null ? null : (
                      <Bar
                        height={height}
                        color={SINGLE_SERIES.bar}
                        hovered={SINGLE_SERIES.hovered}
                        className="rounded-t-[4px]"
                      />
                    )}
                  </Column>
                );
              })}
            </div>
          )}
        </Plot>
      )}
    </FigureBlock>
  );
}

function LegendKey({
  label,
  color,
}: {
  label: string;
  color: string;
}): React.JSX.Element {
  return (
    <li className="flex items-center gap-[6px] text-[12px] text-muted-foreground max-sm:text-[13px]">
      <span
        aria-hidden="true"
        style={{ backgroundColor: color }}
        className="block size-[10px] rounded-[2px]"
      />
      {label}
    </li>
  );
}

/**
 * Tokens in under tokens out, stacked per day, with the legend the pair needs
 * (a stack of two is unreadable without it) and the table button.
 */
export function TokensChartCard({
  days,
}: {
  days: readonly DayPoint[];
}): React.JSX.Element {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const max = seriesMax(days, (day) => day.totalTokens);
  const ticks = max === null ? null : valueTicks(max, 'auto');
  const top = ticks?.[ticks.length - 1] ?? 1;
  return (
    <FigureBlock
      title="Tokens"
      hint="per day"
      control={
        <>
          <ul
            data-slot="tokens-legend"
            className="mr-[6px] flex items-center gap-[14px] max-sm:mr-0 max-sm:gap-[10px]">
            <LegendKey label="In" color={SERIES.tokensIn} />
            <LegendKey label="Out" color={SERIES.tokensOut} />
          </ul>
          <TableButton
            pressed={view === 'table'}
            onToggle={() => setView(view === 'table' ? 'chart' : 'table')}
          />
        </>
      }>
      {view === 'table' ? (
        <DayTable
          days={days}
          columns={TOKENS_TABLE}
          ariaLabel="Tokens in and out per day"
        />
      ) : ticks === null ? (
        <EmptyState
          data-slot="daily-chart-empty"
          className={cn('h-auto', PLOT_HEIGHT)}>
          Nothing measured in this period.
        </EmptyState>
      ) : (
        <Plot
          label="Tokens in and out per day"
          days={days}
          ticks={ticks}
          format={formatTokens}>
          <div className={cn(COLUMNS, columnGap(days.length))}>
            {days.map((day, index) => {
              const input = ((day.inputTokens ?? 0) / top) * 100;
              const output = ((day.outputTokens ?? 0) / top) * 100;
              return (
                <Column
                  key={day.date}
                  day={day}
                  line={tokensTip(day)}
                  index={index}
                  count={days.length}
                  tipBottom={`calc(${input + output}% + 8px)`}
                  className="justify-end gap-[2px]">
                  {day.outputTokens === null ? null : (
                    <Bar
                      height={output}
                      color={SERIES.tokensOut}
                      className="rounded-t-[4px] group-hover/col:opacity-80 group-focus/col:opacity-80"
                    />
                  )}
                  {day.inputTokens === null ? null : (
                    <Bar
                      height={input}
                      color={SERIES.tokensIn}
                      className="group-hover/col:opacity-80 group-focus/col:opacity-80"
                    />
                  )}
                </Column>
              );
            })}
          </div>
        </Plot>
      )}
    </FigureBlock>
  );
}
