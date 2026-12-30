import { MiddleCutText } from '../../components/middle-cut-text';
import { cn } from '../../components/ui/utils';
import { NOT_MEASURED } from '../stats-format';

/**
 * Chart colours, named as the TOKENS themselves.
 *
 * Recharts takes colours as SVG attribute strings, and `var(--color-chart-1)`
 * IS a legal one, so the palette stays a reference into `global.css` rather
 * than a copy of its values and follows the theme.
 *
 * A single series is the neutral ink `chart-1`. Two series on one chart are
 * told apart by hue, which is what tokens in (`chart-3`) and out (`chart-2`)
 * are for.
 */
export const SERIES = {
  spend: 'var(--color-chart-1)',
  tokens: 'var(--color-chart-3)',
  tokensIn: 'var(--color-chart-3)',
  tokensOut: 'var(--color-chart-2)',
  threads: 'var(--color-chart-1)',
  pullRequests: 'var(--color-chart-1)',
  avgTime: 'var(--color-chart-1)',
} as const;

/**
 * A single series on the Stats page — a day's column (added and removed lines
 * alike, told apart by position), a running total, a share bar: `chart-1`, the
 * hovered column `foreground`. They name the theme tokens themselves, not
 * their `--color-*` aliases, so a nested theme (the catalog's side-by-side
 * pair) resolves them in its own scope.
 */
export const SINGLE_SERIES = {
  bar: 'var(--chart-1)',
  hovered: 'var(--foreground)',
} as const;

/** How something ended, as its part of a bar or a column and its glyph. */
export const OUTCOME_TONES = {
  done: { color: 'var(--success)', glyph: 'text-success' },
  partial: { color: 'var(--hint)', glyph: 'text-muted-foreground' },
  failed: { color: 'var(--destructive)', glyph: 'text-destructive' },
  abandoned: { color: 'var(--border)', glyph: 'text-hint' },
  waiting: { color: 'var(--chart-1)', glyph: 'text-muted-foreground' },
  unneeded: { color: 'var(--border-strong)', glyph: 'text-hint' },
} as const;

/** The agents of a stack told apart by hue. Green is left out: beside them it means accepted. */
export const MEMBER_SERIES = [
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-1)',
] as const;

/** The rest of a stack, after the agents of {@link MEMBER_SERIES}. */
export const OTHERS_SERIES = 'var(--border-strong)';

/**
 * The palette for things told apart by POSITION (a lane, a chart series in the
 * transcript). Indexing wraps, so a longer list repeats rather than running out.
 */
const CATEGORY_TOKENS = [
  'var(--color-chart-1)',
  'var(--color-chart-3)',
  'var(--color-chart-2)',
  'var(--color-chart-4)',
  'var(--color-chart-5)',
] as const;

/** The category colour at `index`, wrapping past the end of the palette. */
export function categoryToken(index: number): string {
  return CATEGORY_TOKENS[index % CATEGORY_TOKENS.length] ?? CATEGORY_TOKENS[0];
}

/** Axis + grid styling, shared so the three time charts line up exactly. */
export const AXIS = {
  stroke: 'var(--color-border)',
  tick: {
    fill: 'var(--color-muted-foreground)',
    fontSize: 11,
  },
} as const;

/**
 * The chart area's inner padding.
 *
 * The right margin is the widest because the LAST x tick is centred on the last
 * point, which sits on the plot's right edge — at 8px its label was clipped
 * mid-word ("Aug 1" for "Aug 16"), and the final day is the one a reader looks
 * for first.
 */
export const CHART_MARGIN = { top: 8, right: 24, bottom: 0, left: 8 } as const;

/** A named series with its colour — one row of a {@link SeriesLegend}. */
export interface SeriesKey {
  label: string;
  color: string;
  /**
   * The series' stroke pattern, where it has one — an SVG `stroke-dasharray`.
   *
   * Optional, and absent for every chart on this page: a legend entry is a
   * swatch, and a swatch only needs to show a pattern the CURVE has. It exists
   * because the transcript's chart card gives multi-series lines a dash on top
   * of their colour (the ramp is five shades of one hue, which is not five
   * identities), and a legend that answered such a chart with plain dots would
   * show the reader a key they cannot match to anything on the plot.
   */
  dash?: string | undefined;
  /** The opacity the series is drawn at, so a swatch matches a lightened series. */
  opacity?: number | undefined;
}

/**
 * Which colour is which series.
 *
 * Needed wherever a chart draws more than one: a stack of two token series is
 * unreadable without it, and doubly so on real data, where one segment can be
 * so much larger than the other that the smaller is a sliver.
 */
export function SeriesLegend({
  series,
}: {
  series: readonly SeriesKey[];
}): React.JSX.Element {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {series.map((entry) => (
        <li
          key={entry.label}
          className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {entry.dash === undefined ? (
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: entry.color, opacity: entry.opacity }}
            />
          ) : (
            // A short piece of the actual line, drawn with the actual pattern —
            // the swatch has to be the thing it stands for, or it is a second
            // code the reader has to learn.
            <svg
              aria-hidden="true"
              width="14"
              height="8"
              className="shrink-0"
              viewBox="0 0 14 8">
              <line
                x1="0"
                y1="4"
                x2="14"
                y2="4"
                stroke={entry.color}
                strokeWidth="2"
                strokeDasharray={entry.dash}
              />
            </svg>
          )}
          {entry.label}
        </li>
      ))}
    </ul>
  );
}

/** Longer than this a name may not fit beside its figure, so it is measured. */
const SHORT_NAME = 16;

/** The name of a series on one line, cut in its middle where it does not fit. */
export function SeriesName({ text }: { text: string }): React.JSX.Element {
  return text.length <= SHORT_NAME ? (
    <span className="block truncate">{text}</span>
  ) : (
    <MiddleCutText text={text} />
  );
}

/** One row of a tooltip: a swatch, a name, and the figure. */
export interface TooltipRow {
  label: string;
  /** Already formatted — the tooltip does not know what units it is showing. */
  value: string;
  /** A series colour, or undefined for a row that names no series. */
  color?: string;
  /** True when the figure was never measured, so it reads as such. */
  unmeasured?: boolean;
  /** A line under the row, for what the figure cannot say about itself. */
  note?: string;
}

/**
 * The shared hover panel.
 *
 * Real DOM rather than something the chart library paints, which is the whole
 * reason for choosing an SVG chart library here: the panel is built from the
 * same tokens as every other surface in the app, and a not-measured figure can
 * be SAID rather than left as a blank the reader has to interpret.
 */
export function ChartTooltip({
  title,
  rows,
  cutNames = false,
}: {
  title: string;
  rows: readonly TooltipRow[];
  /** A name past the panel's width loses its middle; names that differ only at the end stay apart. */
  cutNames?: boolean;
}): React.JSX.Element {
  return (
    <div className="pointer-events-none rounded-lg border border-border/60 bg-popover px-3 py-2 shadow-panel-lg">
      <p className="text-xs font-medium text-popover-foreground">{title}</p>
      <ul className="mt-1.5 flex flex-col gap-1 empty:hidden">
        {rows.map((row, index) => (
          <li
            key={`${index}:${row.label}`}
            className={cn(
              'flex items-center gap-x-2 text-xs text-muted-foreground',
              !cutNames && 'flex-wrap',
            )}>
            {row.color ? (
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: row.color }}
              />
            ) : null}
            <span
              className={cn(
                'flex-1',
                cutNames ? 'min-w-0' : 'whitespace-nowrap',
              )}>
              {cutNames ? <SeriesName text={row.label} /> : row.label}
            </span>
            <span
              className={cn(
                'shrink-0 font-medium tabular-nums',
                cutNames ? 'pl-1' : 'pl-3',
                row.unmeasured ? 'text-muted-foreground' : 'text-foreground',
              )}>
              {row.unmeasured ? NOT_MEASURED : row.value}
            </span>
            {row.note && !row.unmeasured ? (
              <span className="w-full">{row.note}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
