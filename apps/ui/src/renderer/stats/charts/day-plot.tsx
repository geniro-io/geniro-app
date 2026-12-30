import { Table2 } from 'lucide-react';

import { EmptyState } from '../../components/empty-state';
import { type FigureColumn, FigureTable } from '../../components/figure-table';
import { useShowAll } from '../../components/show-all';
import { Button } from '../../components/ui/button';
import { PHONE_TOUCH_REACH_CLASS } from '../../components/ui/touch-reach';
import { cn } from '../../components/ui/utils';
import { useNarrowViewport } from '../../components/use-narrow-viewport';
import { ChartTooltip, type TooltipRow } from './chart-theme';

export const PLOT_HEIGHT = 'h-[190px] max-sm:h-[150px]';
/** The row the columns of a plot stand in, with {@link columnGap}. */
export const COLUMNS = 'absolute inset-0 flex items-end justify-between';
const TABLE_ROWS = 4;
/** A table of more columns than this scrolls in itself rather than cutting their names. */
const PLAIN_COLUMNS = 3;
const X_LABELS = 5;
const PHONE_X_LABELS = 3;

/** A column's place on the x axis: its key and its label. */
export interface PlotDay {
  date: string;
  label: string;
}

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
export function columnGap(count: number): string {
  return count <= 45 ? 'gap-[2px]' : count <= 120 ? 'gap-px' : 'gap-0';
}

/** A day's figures above its column. */
export function Tip({
  title,
  line,
  index,
  count,
  bottom,
}: {
  title: string;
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
      <b className="block font-medium text-foreground">{title}</b>
      {line}
    </div>
  );
}

/** A day's parts beside its column, so they never cover it. */
export function SideTip({
  title,
  rows,
  index,
  count,
}: {
  title: string;
  rows: readonly TooltipRow[];
  index: number;
  count: number;
}): React.JSX.Element {
  return (
    <div
      role="tooltip"
      data-slot="daily-tip"
      className={cn(
        'pointer-events-none absolute top-0 z-[3] hidden w-max max-w-[220px] group-hover/col:block group-focus/col:block max-sm:[&_*]:text-[13px]',
        index < count / 2 ? 'left-full ml-[8px]' : 'right-full mr-[8px]',
      )}>
      <ChartTooltip title={title} rows={rows} />
    </div>
  );
}

/**
 * One day's place in the plot. Its `tip` shows while the column is hovered, and
 * after a tap, which focuses it, since a phone has no hover.
 */
export function Column({
  day,
  tip,
  className,
  children,
}: {
  day: PlotDay;
  tip: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="daily-column"
      data-day={day.date}
      tabIndex={-1}
      className={cn(
        'group/col relative flex h-full max-w-[24px] min-w-0 flex-1 flex-col outline-none',
        className,
      )}>
      {children}
      {tip}
    </div>
  );
}

export function Bar({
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
export function Plot({
  label,
  days,
  ticks,
  format,
  mirror = false,
  children,
}: {
  label: string;
  days: readonly PlotDay[];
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
            className="absolute right-0 translate-y-1/2 text-[12px] leading-none whitespace-nowrap text-hint tabular-nums max-sm:text-[13px]">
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

/** In place of a plot no day of which was measured, at the plot's height. */
export function NothingMeasured(): React.JSX.Element {
  return (
    <EmptyState
      data-slot="daily-chart-empty"
      className={cn('h-auto', PLOT_HEIGHT)}>
      Nothing measured in this period.
    </EmptyState>
  );
}

/** A total through each day as a line over its area, the last one written at its end. */
export function RunningTotal({
  values,
  ticks,
  color,
  label,
}: {
  /** The total through each day. */
  values: readonly number[];
  ticks: readonly number[];
  color: string;
  /** The last value in words. */
  label: string;
}): React.JSX.Element {
  const width = 1000;
  const height = 180;
  const top = ticks[ticks.length - 1] ?? 1;
  const oneDay = values.length < 2;
  const points = values.map((value, index) => ({
    x: oneDay ? 0 : Math.round((index / (values.length - 1)) * width),
    y: Math.round(height - (value / top) * height),
  }));
  const line = points.map((point) => `${point.x},${point.y}`).join(' ');
  const last = points[points.length - 1];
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
      {last === undefined ? null : (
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
            {label}
          </span>
        </>
      )}
    </div>
  );
}

/** Shows a chart as a table and back. */
export function TableButton({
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

/** One figure of a day in a chart's table. */
export interface DayColumn<Day> {
  header: string;
  cell: (day: Day) => string;
}

/** The chart's own days as a table, newest first. */
export function DayTable<Day extends PlotDay>({
  days,
  columns,
  ariaLabel,
  dayHeader = 'Day',
}: {
  days: readonly Day[];
  columns: readonly DayColumn<Day>[];
  ariaLabel: string;
  dayHeader?: string;
}): React.JSX.Element {
  const wide = columns.length > PLAIN_COLUMNS;
  const newestFirst = [...days].reverse();
  const { shown, expanded, setExpanded } = useShowAll(newestFirst, TABLE_ROWS);
  const cells: FigureColumn<Day>[] = [
    { header: dayHeader, cell: (day) => day.label },
    ...columns.map((column): FigureColumn<Day> => ({
      header: column.header,
      align: 'end',
      cell: column.cell,
    })),
  ];
  return (
    <>
      <div className={cn(wide && 'overflow-x-auto')}>
        <FigureTable
          emptyLabel=""
          ariaLabel={ariaLabel}
          template={
            wide
              ? `minmax(64px,1fr) repeat(${columns.length}, 112px)`
              : `minmax(0,1fr) repeat(${columns.length}, 80px)`
          }
          {...(wide ? { className: 'min-w-max' } : {})}
          columns={cells}
          rows={shown}
          rowKey={(day) => day.date}
        />
      </div>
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

export function LegendKey({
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
