import { cva } from 'class-variance-authority';

import { Skeleton } from './ui/skeleton';
import { cn } from './ui/utils';

/**
 * A tiny trend line under a figure — the figure beside it carries the number,
 * so the line is hidden from assistive tech. A null value is a gap: the line
 * breaks there instead of dipping to zero, and a lone reading is a dot.
 */
function Sparkline({
  values,
  color,
}: {
  values: readonly (number | null)[];
  color: string;
}): React.JSX.Element | null {
  const measured = values.filter((value): value is number => value !== null);
  if (values.length < 2 || measured.length === 0) {
    return null;
  }
  const width = 96;
  const height = 24;
  const max = Math.max(...measured);
  const min = Math.min(...measured);
  const span = max - min || 1;
  const segments: { x: number; y: number }[][] = [];
  let open = false;
  values.forEach((value, index) => {
    if (value === null) {
      open = false;
      return;
    }
    const point = {
      x: (index / (values.length - 1)) * width,
      y: height - 2 - ((value - min) / span) * (height - 4),
    };
    if (open) {
      segments[segments.length - 1]?.push(point);
    } else {
      segments.push([point]);
      open = true;
    }
  });
  return (
    <svg
      aria-hidden="true"
      data-slot="kpi-sparkline"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible">
      {segments.map((segment, index) =>
        segment.length === 1 ? (
          <circle
            key={index}
            cx={segment[0]?.x.toFixed(1)}
            cy={segment[0]?.y.toFixed(1)}
            r={1.5}
            fill={color}
          />
        ) : (
          <polyline
            key={index}
            points={segment
              .map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`)
              .join(' ')}
            fill="none"
            stroke={color}
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ),
      )}
    </svg>
  );
}

/**
 * The leading-figure tile's trend: a 56×20 hairline with its last day marked
 * by a dot in the primary ink. A null reading is a gap, never a dip to zero.
 */
function HeroSparkline({
  values,
}: {
  values: readonly (number | null)[];
}): React.JSX.Element | null {
  const measured = values.filter((value): value is number => value !== null);
  if (values.length < 2 || measured.length === 0) {
    return null;
  }
  const width = 56;
  const height = 20;
  const max = Math.max(...measured);
  const min = Math.min(...measured);
  const span = max - min || 1;
  const point = (value: number, index: number): { x: number; y: number } => ({
    x: 3 + (index / (values.length - 1)) * (width - 6),
    y: height - 4 - ((value - min) / span) * (height - 8),
  });
  const segments: { x: number; y: number }[][] = [];
  let open = false;
  let last: { x: number; y: number } | null = null;
  values.forEach((value, index) => {
    if (value === null) {
      open = false;
      return;
    }
    const at = point(value, index);
    last = at;
    if (open) {
      segments[segments.length - 1]?.push(at);
    } else {
      segments.push([at]);
      open = true;
    }
  });
  const end = last as { x: number; y: number } | null;
  return (
    <svg
      aria-hidden="true"
      data-slot="kpi-sparkline"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="-my-[2px] -mr-[2px] min-w-0 shrink text-hint max-sm:-mr-[4px]">
      {segments
        .filter((segment) => segment.length > 1)
        .map((segment, index) => (
          <polyline
            key={index}
            points={segment
              .map((at) => `${at.x.toFixed(1)},${at.y.toFixed(1)}`)
              .join(' ')}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
      {end === null ? null : (
        <circle
          cx={end.x.toFixed(1)}
          cy={end.y.toFixed(1)}
          r={2.5}
          className="fill-foreground"
        />
      )}
    </svg>
  );
}

const heroTileVariants = cva(
  'relative flex h-[92px] min-w-0 flex-col rounded-card px-[14px] py-[12px] text-left',
  {
    variants: {
      selected: {
        true: 'bg-accent',
        false: 'bg-card',
      },
      interactive: {
        true: 'cursor-pointer focus-outline transition-colors duration-fast ease-standard',
        false: '',
      },
    },
    compoundVariants: [
      { selected: false, interactive: true, class: 'is-hover:bg-accent/50' },
    ],
    defaultVariants: { selected: false, interactive: false },
  },
);

/**
 * One figure of a statistics page. Two layouts share the component:
 *
 * - `strip` (the default, Teams' Statistics): a caption, the number in large
 *   tabular type, its trend and a note; a figure nothing measured is a dash.
 * - `hero` (the Stats page): a tile of one fixed height with the caption, the
 *   figure, a sub-figure and a per-day sparkline. Given `onSelect` it is a
 *   button whose pick is a tone, never a ring. A figure nothing measured reads
 *   "—" with its `reason` instead of a sub-figure; `loading` draws the same
 *   box as a static skeleton.
 */
export function KpiTile({
  caption,
  value,
  trend = null,
  note = null,
  color = 'var(--color-chart-1)',
  layout = 'strip',
  sub = null,
  reason = null,
  footer,
  selected = false,
  onSelect,
  loading = false,
  title,
}: {
  caption: string;
  value: string | null;
  /** One reading per step; null is a step nothing measured, drawn as a gap. */
  trend?: readonly (number | null)[] | null;
  /** A short line under the trend, for what the figure includes. */
  note?: string | null;
  /** A series colour from `stats/charts/chart-theme.tsx`; the strip layout only. */
  color?: string;
  layout?: 'strip' | 'hero';
  /** The hero's line under the figure, such as "$13.75 a day". */
  sub?: string | null;
  /** Why a hero's figure is "—"; replaces the sub-figure. */
  reason?: string | null;
  /** The hero's line under the figure in place of the sub-figure, such as a bar. */
  footer?: React.ReactNode;
  /** The hero tile that is picked. */
  selected?: boolean;
  /** Makes the hero a button; absent, it is a plain tile. */
  onSelect?: () => void;
  /** A hero's placeholder of the same size. */
  loading?: boolean;
  /** The hero's hover text, for what its figure includes. */
  title?: string | undefined;
}): React.JSX.Element {
  if (layout === 'hero') {
    if (loading) {
      return (
        <div
          data-slot="kpi-tile"
          data-state="loading"
          className={heroTileVariants()}>
          <Skeleton className="h-[10px] w-[64px]" />
          <Skeleton className="mt-[10px] h-[22px] w-[110px] rounded-[4px]" />
          <Skeleton className="mt-[9px] h-[9px] w-[84px]" />
        </div>
      );
    }
    const unmeasured = value === null;
    const body = (
      <>
        <div
          data-slot="kpi-caption-row"
          className="flex min-w-0 items-center gap-[8px]">
          <span className="type-meta max-w-full shrink-0 truncate text-muted-foreground">
            {caption}
          </span>
          {trend === null || unmeasured ? null : (
            <HeroSparkline values={trend} />
          )}
        </div>
        <span
          className={cn(
            'mt-[5px] truncate text-[24px] leading-[1.2] font-semibold tracking-[-0.01em] whitespace-nowrap tabular-nums',
            unmeasured && 'text-muted-foreground',
          )}
          title={value ?? undefined}>
          {value ?? '—'}
        </span>
        {unmeasured && reason !== null ? (
          <span data-slot="kpi-reason" className="type-meta mt-[4px] text-hint">
            {reason}
          </span>
        ) : footer === undefined ? (
          <span
            data-slot="kpi-sub"
            className="type-meta mt-[2px] truncate text-hint">
            {sub ?? '\u00a0'}
          </span>
        ) : (
          <div data-slot="kpi-footer" className="mt-auto">
            {footer}
          </div>
        )}
      </>
    );
    return onSelect === undefined ? (
      <div
        data-slot="kpi-tile"
        title={title}
        className={heroTileVariants({ selected })}>
        {body}
      </div>
    ) : (
      <button
        type="button"
        data-slot="kpi-tile"
        title={title}
        aria-pressed={selected}
        onClick={onSelect}
        className={heroTileVariants({ selected, interactive: true })}>
        {body}
      </button>
    );
  }
  return (
    <div
      data-slot="kpi-tile"
      className="flex min-w-0 flex-col gap-[6px] p-[19px]">
      <span className="text-[11.5px] font-medium tracking-[0.02em] text-muted-foreground uppercase">
        {caption}
      </span>
      <span
        className={cn(
          'truncate text-kpi font-semibold whitespace-nowrap tabular-nums',
          value === null && 'text-muted-foreground',
        )}
        title={value ?? undefined}>
        {value ?? '—'}
      </span>
      <span className="h-[23px]">
        {trend === null ? null : <Sparkline values={trend} color={color} />}
      </span>
      {note === null ? null : (
        <span className="text-[11.5px] text-muted-foreground">{note}</span>
      )}
    </div>
  );
}

const kpiStripVariants = cva('grid rounded-card ring-1 ring-border', {
  variants: {
    columns: {
      3: 'grid-cols-1 @lg:grid-cols-3',
      4: 'grid-cols-2 @3xl:grid-cols-4',
    },
    divided: {
      true: 'gap-px overflow-hidden bg-border [&>*]:rounded-none',
      false: 'bg-card',
    },
  },
  compoundVariants: [
    { columns: 4, divided: true, class: 'grid-cols-2 @lg:grid-cols-4' },
  ],
  defaultVariants: { divided: false },
});

/**
 * The strip of KPI tiles: one frame around them, no lines between. `columns`
 * is how many tiles it holds, so every row it draws is full. `divided` draws a
 * hairline between hero tiles instead: two columns, then four from `@lg`.
 */
export function KpiStrip({
  columns = 4,
  divided = false,
  children,
}: {
  columns?: 3 | 4;
  divided?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="@container">
      <div
        data-slot="kpi-strip"
        data-divided={divided}
        className={kpiStripVariants({ columns, divided })}>
        {children}
      </div>
    </div>
  );
}
