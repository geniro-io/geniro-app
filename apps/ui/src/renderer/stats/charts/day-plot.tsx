import { Check, Table2 } from 'lucide-react';
import { createContext, useContext, useState } from 'react';

import { EmptyState } from '../../components/empty-state';
import { type FigureColumn, FigureTable } from '../../components/figure-table';
import { useShowAll } from '../../components/show-all';
import { Button } from '../../components/ui/button';
import { PHONE_TOUCH_REACH_CLASS } from '../../components/ui/touch-reach';
import { cn } from '../../components/ui/utils';
import { useElementSize } from '../../components/use-element-size';
import { useNarrowViewport } from '../../components/use-narrow-viewport';
import { ChartTooltip, SeriesName, type TooltipRow } from './chart-theme';

export const PLOT_HEIGHT = 'h-[190px] max-sm:h-[150px]';
/** The least a plot that takes the rest of its block shrinks to under a tall legend. */
const FILLED_PLOT = 'min-h-[110px]';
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

/** A day something happened on, drawn as a dashed line after the column it fell in. */
export interface PlotMark {
  /** The column's day. */
  date: string;
  label: string;
  /** The label where the full one has no room. */
  short: string;
}

/** The room over a plot its marks' labels stand in. */
const MARK_ROOM = 22;
const COLUMN_WIDTH = 24;
/** The least a label takes, with the space after it. */
const MARK_LABEL = { label: 88, short: 30 } as const;
const MARK_DIGIT = 8;

/** The gaps between a long period's days would alone be wider than the plot and push every column out of it. */
function columnGap(count: number): string {
  return count <= 45 ? 'gap-[2px]' : count <= 120 ? 'gap-px' : 'gap-0';
}

/**
 * The side of its line each mark's label stands on: after it, or before it at
 * the plot's end. One with no room up to the next line is left out.
 */
function placedLabels(
  at: readonly number[],
  last: number,
  pitch: number,
  words: keyof typeof MARK_LABEL,
): Map<number, 'after' | 'before'> {
  const room = MARK_LABEL[words];
  const placed = new Map<number, 'after' | 'before'>();
  let taken = 0;
  at.forEach((index, order) => {
    const line = index * pitch;
    const next = at[order + 1];
    if ((next === undefined ? last : next) * pitch - line >= room) {
      placed.set(index, 'after');
      taken = line + room;
    } else if (next === undefined && line - taken >= room) {
      placed.set(index, 'before');
    } else {
      taken = line;
    }
  });
  return placed;
}

/** Short labels alone over their lines, for marks too close even for those beside them. */
function stackedLabels(
  at: readonly { index: number; short: string }[],
  pitch: number,
): Map<number, 'over'> {
  const placed = new Map<number, 'over'>();
  let free = Number.NEGATIVE_INFINITY;
  for (const { index, short } of at) {
    const half = (short.length * MARK_DIGIT) / 2;
    const line = index * pitch;
    if (line - half >= free) {
      placed.set(index, 'over');
      free = line + half;
    }
  }
  return placed;
}

/**
 * A plot's marks, laid in the same grid as its columns. The labels are all in
 * full, all short, or all a bare count over the line, whichever is the longest
 * every mark has room for. The tips and the table name every mark, one without
 * a label too.
 */
function PlotMarks({
  days,
  marks,
}: {
  days: readonly PlotDay[];
  marks: readonly PlotMark[];
}): React.JSX.Element {
  const [measure, { width }] = useElementSize();
  const last = days.length - 1;
  const pitch = last < 1 ? width : (width - COLUMN_WIDTH) / last;
  const markOf = new Map(marks.map((mark) => [mark.date, mark]));
  const at = days.flatMap((day, index) =>
    markOf.has(day.date) ? [index] : [],
  );
  const words =
    width === 0
      ? 'label'
      : (['label', 'short'] as const).find(
          (each) => placedLabels(at, last, pitch, each).size === at.length,
        );
  const placed: ReadonlyMap<number, 'after' | 'before' | 'over'> =
    words === undefined
      ? stackedLabels(
          at.map((index) => ({
            index,
            short: markOf.get(days[index]!.date)!.short,
          })),
          pitch,
        )
      : placedLabels(at, last, pitch, words);
  const offset = Math.min(5, Math.max(1, (pitch - COLUMN_WIDTH) / 2));
  return (
    <div
      ref={measure}
      aria-hidden="true"
      data-slot="plot-marks"
      style={{ top: -MARK_ROOM }}
      className={cn(
        'pointer-events-none absolute inset-x-0 bottom-0 z-[1] flex justify-between',
        columnGap(days.length),
      )}>
      {days.map((day, index) => {
        const mark = markOf.get(day.date);
        const side = placed.get(index);
        return (
          <span
            key={day.date}
            className="relative h-full max-w-[24px] min-w-0 flex-1">
            {mark === undefined ? null : (
              <span
                data-slot="plot-mark"
                style={{ right: -offset }}
                className={cn(
                  'absolute bottom-0 border-l border-dashed border-muted-foreground/70',
                  side === 'over' ? 'top-[17px]' : 'top-0',
                )}>
                {side === undefined ? null : (
                  <span
                    className={cn(
                      'absolute flex items-center gap-[4px] text-[12px] leading-[16px] whitespace-nowrap text-muted-foreground tabular-nums max-sm:text-[13px]',
                      side === 'over'
                        ? 'bottom-full left-0 -translate-x-1/2'
                        : 'top-0',
                      side === 'before' && 'right-[6px]',
                      side === 'after' && 'left-[6px]',
                    )}>
                    {side === 'over' ? null : (
                      <Check aria-hidden="true" className="size-[12px]" />
                    )}
                    {mark[words ?? 'short']}
                  </span>
                )}
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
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

/** Whether the column in it is the one Tab stops at. */
const TabStopContext = createContext(false);

const NEXT_COLUMN: Record<string, (from: number, last: number) => number> = {
  ArrowLeft: (from) => Math.max(from - 1, 0),
  ArrowRight: (from, last) => Math.min(from + 1, last),
  Home: () => 0,
  End: (_, last) => last,
};

function nearestColumn(plot: HTMLElement, x: number): HTMLElement | undefined {
  const from = (column: Element): number => {
    const { left, width } = column.getBoundingClientRect();
    return Math.abs(left + width / 2 - x);
  };
  return [...plot.querySelectorAll<HTMLElement>('[data-day]')].reduce<
    HTMLElement | undefined
  >(
    (nearest, column) =>
      nearest === undefined || from(column) < from(nearest) ? column : nearest,
    undefined,
  );
}

/**
 * The columns of a plot, one per day. Tab stops once, at the last day or the
 * one last read; the arrows, Home and End go from day to day, each showing its tip.
 * With `pressNearest` a press between the columns reads the nearest one.
 */
export function DayColumns<Day extends PlotDay>({
  days,
  className,
  pressNearest = false,
  children,
}: {
  days: readonly Day[];
  className?: string;
  pressNearest?: boolean;
  /** Draws one {@link Column}. */
  children: (day: Day, index: number) => React.ReactNode;
}): React.JSX.Element {
  const [read, setRead] = useState<string | null>(null);
  const last = days.length - 1;
  const at = days.findIndex((day) => day.date === read);
  const stop = at < 0 ? last : at;
  return (
    <div
      className={cn(
        'absolute inset-0 flex items-end justify-between',
        columnGap(days.length),
        className,
      )}
      onFocus={(event) =>
        setRead(
          event.target.closest<HTMLElement>('[data-day]')?.dataset.day ?? null,
        )
      }
      {...(pressNearest
        ? {
            onClick: (event: React.MouseEvent<HTMLElement>) =>
              nearestColumn(event.currentTarget, event.clientX)?.focus({
                preventScroll: true,
              }),
          }
        : {})}
      onKeyDown={(event) => {
        const next = NEXT_COLUMN[event.key];
        if (
          next === undefined ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        ) {
          return;
        }
        event.preventDefault();
        const column = event.currentTarget.children[next(stop, last)];
        if (column instanceof HTMLElement) {
          column.focus();
        }
      }}>
      {days.map((day, index) => (
        <TabStopContext.Provider key={day.date} value={index === stop}>
          {children(day, index)}
        </TabStopContext.Provider>
      ))}
    </div>
  );
}

/**
 * A day's parts beside its column, so they never cover it. A phone has no room
 * beside every column: there they stand at the far side of the plot, which takes
 * a {@link Column} with no position of its own (`max-sm:static`).
 */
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
        'pointer-events-none absolute top-0 z-[3] hidden w-max max-w-[280px] group-hover/col:block group-focus/col:block max-sm:max-w-[calc(100vw-160px)] max-sm:[&_*]:text-[13px]',
        index < count / 2
          ? 'left-full ml-[8px] max-sm:right-0 max-sm:left-auto max-sm:ml-0'
          : 'right-full mr-[8px] max-sm:right-auto max-sm:left-0 max-sm:mr-0',
      )}>
      <ChartTooltip title={title} rows={rows} cutNames />
    </div>
  );
}

/**
 * One day's place in the plot. Its `tip` shows while the column is hovered or
 * focused, which a tap does too, since a phone has no hover.
 */
export function Column({
  day,
  label,
  tip,
  className,
  children,
}: {
  day: PlotDay;
  /** What the tip says, for a screen reader. */
  label: string;
  tip: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const tabStop = useContext(TabStopContext);
  return (
    <div
      data-slot="daily-column"
      data-day={day.date}
      role="img"
      aria-label={label}
      tabIndex={tabStop ? 0 : -1}
      className={cn(
        'group/col relative flex h-full max-w-[24px] min-w-0 flex-1 flex-col rounded-[2px] focus-outline focus-visible:z-[1]',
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
  hollow = false,
  className,
}: {
  height: number;
  color: string;
  /** The colour the bar takes while its column is hovered. */
  hovered?: string;
  /** Its outline alone, for a figure not to be read like the others. */
  hollow?: boolean;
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
        'transition-colors duration-fast ease-standard',
        height > 0 && 'min-h-[2px]',
        hollow
          ? 'border-[1.5px] border-b-0 border-[var(--bar)] bg-card'
          : 'bg-[var(--bar)]',
        hovered === undefined
          ? null
          : hollow
            ? 'group-hover/col:border-[var(--bar-hovered)] group-focus/col:border-[var(--bar-hovered)]'
            : 'group-hover/col:bg-[var(--bar-hovered)] group-focus/col:bg-[var(--bar-hovered)]',
        className,
      )}
    />
  );
}

const PLOT_GRID =
  'grid grid-cols-[40px_minmax(0,1fr)] gap-x-[8px] max-sm:grid-cols-[44px_minmax(0,1fr)]';

/**
 * In place of a {@link Plot} whose days are still on their way: its height, its
 * gridlines and the room for its day labels, with `children` over them.
 */
export function PlotWaiting({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div data-slot="plot-waiting" className={PLOT_GRID}>
      <div className={cn('relative col-span-2', PLOT_HEIGHT)}>
        <div className="absolute inset-y-0 right-0 left-[48px] animate-fade-in-late max-sm:left-[52px]">
          {[0, 1, 2, 3].map((step) => (
            <i
              key={step}
              style={{ bottom: `${(step / 3) * 100}%` }}
              className={cn(
                'absolute right-0 left-0 h-px bg-border',
                step > 0 && 'opacity-60',
              )}
            />
          ))}
        </div>
        {children}
      </div>
      <div className="col-span-2 h-[calc(1lh+5px)] text-[12px] max-sm:text-[13px]" />
    </div>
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
  fill = false,
  marks,
  children,
}: {
  label: string;
  days: readonly PlotDay[];
  ticks: readonly number[];
  format: (value: number) => string;
  mirror?: boolean;
  /** Takes the height its block has left instead of its own. */
  fill?: boolean;
  /** Days marked over the plot; with none of them it still keeps their labels' room. */
  marks?: readonly PlotMark[];
  children: React.ReactNode;
}): React.JSX.Element {
  const low = ticks[0] ?? 0;
  const high = ticks[ticks.length - 1] ?? 1;
  const at = (value: number): number => ((value - low) / (high - low)) * 100;
  const phone = useNarrowViewport();
  const labelled = new Set(
    labelIndexes(days.length, phone ? PHONE_X_LABELS : X_LABELS),
  );
  const height = fill ? FILLED_PLOT : PLOT_HEIGHT;
  const labelOf = (tick: number): string =>
    !mirror || tick === 0
      ? format(tick)
      : tick > 0
        ? `+${format(tick)}`
        : `−${format(-tick)}`;
  return (
    <div
      className={cn(PLOT_GRID, fill && 'flex-1 grid-rows-[minmax(0,1fr)_auto]')}
      style={marks === undefined ? undefined : { paddingTop: MARK_ROOM }}>
      <div className={cn('relative', height)} aria-hidden="true">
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
        role="group"
        aria-label={label}
        className={cn('relative', height, !mirror && 'border-b border-border')}>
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
        {marks === undefined || marks.length === 0 ? null : (
          <PlotMarks days={days} marks={marks} />
        )}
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
export function NothingMeasured({
  fill = false,
}: {
  fill?: boolean;
}): React.JSX.Element {
  return (
    <EmptyState
      data-slot="daily-chart-empty"
      className={cn('h-auto', fill ? 'flex-1' : PLOT_HEIGHT)}>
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
  /** The text goes on to the next line instead of being cut. */
  wrap?: boolean;
}

/** The chart's own days as a table, newest first. */
export function DayTable<Day extends PlotDay>({
  days,
  columns,
  ariaLabel,
  dayHeader = 'Day',
  template,
}: {
  days: readonly Day[];
  columns: readonly DayColumn<Day>[];
  ariaLabel: string;
  dayHeader?: string;
  /** The width of each column, the day first, where a few equal ones leave the day no room. */
  template?: string;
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
      ...(column.wrap ? { wrap: true } : {}),
    })),
  ];
  return (
    <>
      <div className={cn(wide && 'overflow-x-auto')}>
        <FigureTable
          emptyLabel=""
          ariaLabel={ariaLabel}
          template={
            template ??
            (wide
              ? `minmax(64px,1fr) repeat(${columns.length}, 112px)`
              : `minmax(0,1fr) repeat(${columns.length}, 80px)`)
          }
          {...(wide ? { className: 'min-w-max', wrapHeaders: true } : {})}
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
    <li className="flex max-w-[240px] min-w-0 items-center gap-[6px] text-[12px] text-muted-foreground max-sm:max-w-[calc(50%-7px)] max-sm:text-[13px]">
      <span
        aria-hidden="true"
        style={{ backgroundColor: color }}
        className="block size-[10px] shrink-0 rounded-[2px]"
      />
      <span className="min-w-0">
        <SeriesName text={label} />
      </span>
    </li>
  );
}
