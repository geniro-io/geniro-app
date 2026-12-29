import { PHONE_TOUCH_REACH_TALL_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

export interface QuickFilter<T extends string> {
  id: T;
  label: string;
  /** A figure after the label; null draws none. */
  count?: number | null;
  /** The count asks for the user ("Waiting"): drawn in the attention colour. */
  attention?: boolean;
}

/**
 * A row of filters that narrow what is shown, each always visible with its
 * count: 24px, radius 12, padding 0 9, 12/500 in the secondary text; the one
 * on takes the chips tone and ink. A count is in the hint colour, the one
 * that needs the user in attention 600, 6px apart. On a phone 30px, radius
 * 15, padding 0 12, 13.5px.
 *
 * Not `segmented-control`, which switches what a screen IS; not a `Menu`,
 * which hides the counts behind a press.
 */
export function QuickFilters<T extends string>({
  filters,
  value,
  onSelect,
  label,
  className,
}: {
  filters: readonly QuickFilter<T>[];
  value: T;
  onSelect: (id: T) => void;
  label: string;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      role="group"
      aria-label={label}
      data-slot="quick-filters"
      className={cn(
        'flex max-w-full min-w-0 items-center gap-[6px] overflow-x-auto [scrollbar-width:none] max-sm:-my-[7px] max-sm:py-[7px]',
        className,
      )}>
      {filters.map((filter) => {
        const on = filter.id === value;
        return (
          <button
            key={filter.id}
            type="button"
            aria-pressed={on}
            title={filter.label}
            onClick={() => onSelect(filter.id)}
            className={cn(
              'inline-flex h-[24px] shrink-0 cursor-pointer items-center gap-[5px] rounded-[12px] px-[9px] text-[12px]/[16px] font-medium whitespace-nowrap text-muted-foreground transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground max-sm:h-[30px] max-sm:min-w-touch max-sm:justify-center max-sm:rounded-[15px] max-sm:px-[12px] max-sm:text-[13.5px]',
              PHONE_TOUCH_REACH_TALL_CLASS,
              on && 'bg-accent text-foreground',
            )}>
            <span className="max-w-[200px] truncate">{filter.label}</span>
            {filter.count === undefined || filter.count === null ? null : (
              <span
                data-slot="quick-filter-count"
                className={cn(
                  'tabular-nums',
                  filter.attention && filter.count > 0
                    ? 'font-semibold text-attention'
                    : 'font-normal text-hint',
                )}>
                {filter.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
