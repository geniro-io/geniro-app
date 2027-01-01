import { cva } from 'class-variance-authority';

import { Skeleton } from './ui/skeleton';
import { cn } from './ui/utils';

const heroTileVariants = cva(
  'relative flex min-h-[94px] min-w-0 flex-col rounded-card px-[14px] py-[12px] text-left max-sm:min-h-[98px]',
  {
    variants: {
      selected: {
        true: 'bg-accent',
        false: 'bg-card',
      },
      qualified: { true: 'min-h-[116px] max-sm:min-h-[122px]', false: '' },
      interactive: {
        true: 'cursor-pointer focus-outline transition-colors duration-fast ease-standard',
        false: '',
      },
    },
    compoundVariants: [
      { selected: false, interactive: true, class: 'is-hover:bg-accent/50' },
    ],
    defaultVariants: { selected: false, qualified: false, interactive: false },
  },
);

/**
 * One figure of a statistics page (Usage, a team's results): a tile of one
 * height with the caption, the figure and a sub-figure. Given `onSelect` it is
 * a button whose pick is a tone, never a ring. A figure nothing measured reads
 * "—" with its `reason` instead of a sub-figure; `loading` draws the same box
 * and caption over a static skeleton. `help` is a "?" in the tile's top corner,
 * outside the button.
 */
export function KpiTile({
  caption,
  value,
  sub = null,
  reason = null,
  qualifier,
  selected = false,
  onSelect,
  loading = false,
  help,
}: {
  caption: string;
  value: string | null;
  /** The line under the figure, such as "$13.75 a day". */
  sub?: string | null;
  /** Why the figure is "—"; replaces the sub-figure. */
  reason?: string | null;
  /** What the figure is limited to, under it and before the sub-figure; the tile is a line taller, while loading too. */
  qualifier?: string | undefined;
  /** The tile that is picked. */
  selected?: boolean;
  /** Makes the tile a button; absent, it is a plain tile. */
  onSelect?: () => void;
  /** A placeholder of the same size. */
  loading?: boolean;
  /** The "?" in its top corner. */
  help?: React.ReactNode;
}): React.JSX.Element {
  const captionView = (
    <span
      data-slot="kpi-caption"
      className={cn(
        'type-meta max-w-full truncate text-muted-foreground max-sm:text-[13px]',
        help !== undefined && 'pr-[22px]',
      )}>
      {caption}
    </span>
  );
  const qualifierView =
    qualifier === undefined ? null : (
      <span
        data-slot="kpi-qualifier"
        className="type-meta mt-[2px] truncate text-muted-foreground max-sm:text-[13px]">
        {qualifier}
      </span>
    );
  const qualified = qualifier !== undefined;
  if (loading) {
    return (
      <div
        data-slot="kpi-tile"
        data-state="loading"
        className={heroTileVariants({ qualified })}>
        {captionView}
        <Skeleton className="mt-[9px] h-[26px] w-[110px] max-w-full animate-fade-in-late rounded-[4px]" />
        {qualifierView}
        <Skeleton className="mt-[8px] h-[9px] w-[84px] max-w-full animate-fade-in-late" />
      </div>
    );
  }
  const unmeasured = value === null;
  const body = (
    <>
      {captionView}
      <span
        className={cn(
          'mt-[5px] truncate text-[24px] leading-[1.2] font-semibold tracking-[-0.01em] whitespace-nowrap tabular-nums',
          unmeasured && 'text-muted-foreground',
        )}
        title={value ?? undefined}>
        {value ?? '—'}
      </span>
      {qualifierView}
      {unmeasured && reason !== null ? (
        <span
          data-slot="kpi-reason"
          className="type-meta mt-[2px] text-hint max-sm:text-[13px]">
          {reason}
        </span>
      ) : (
        <span
          data-slot="kpi-sub"
          title={sub ?? undefined}
          className="type-meta mt-[2px] truncate text-hint max-sm:text-[13px]">
          {sub ?? '\u00a0'}
        </span>
      )}
    </>
  );
  const tile =
    onSelect === undefined ? (
      <div
        data-slot="kpi-tile"
        className={heroTileVariants({ selected, qualified })}>
        {body}
      </div>
    ) : (
      <button
        type="button"
        data-slot="kpi-tile"
        aria-pressed={selected}
        onClick={onSelect}
        className={heroTileVariants({
          selected,
          qualified,
          interactive: true,
        })}>
        {body}
      </button>
    );
  return help === undefined ? (
    tile
  ) : (
    <div className="relative grid min-w-0">
      {tile}
      <span className="absolute top-[11px] right-[10px] flex sm:[&_button]:-m-[5px] sm:[&_button]:p-[5px]">
        {help}
      </span>
    </div>
  );
}
