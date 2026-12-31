import { HelpHint } from './help-hint';
import { FoldChevron } from './ui/fold-chevron';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

/**
 * The bar over one group of a list: a press on its name folds the group, a "?"
 * explains it, and what acts on the whole group stands at its end, over the
 * rows' own controls. It stays at the top while its rows scroll under it. On a
 * phone it runs from edge to edge.
 */
export function GroupBar({
  label,
  shortLabel,
  icon,
  count = null,
  help,
  attention = false,
  folded,
  onFold,
  children,
}: {
  label: string;
  /** What a phone calls it, where the whole name leaves no room for the controls. */
  shortLabel?: string;
  icon?: React.ReactNode;
  /** How many the group holds; words where a filter hides some of them ("3 of 8"). */
  count?: number | string | null;
  help?: React.ReactNode;
  /** What stands under it waits for the user. */
  attention?: boolean;
  folded: boolean;
  onFold: (folded: boolean) => void;
  /** The group's own controls. */
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <header
      data-slot="group-bar"
      className="sticky top-0 z-[2] flex h-[36px] shrink-0 items-center gap-[8px] rounded-control bg-muted pr-[10px] pl-[12px] max-sm:h-[44px] max-sm:rounded-none max-sm:px-[16px]">
      <button
        type="button"
        aria-expanded={!folded}
        onClick={() => onFold(!folded)}
        className={cn(
          'flex h-[28px] min-w-0 cursor-pointer items-center gap-[8px] rounded-md pr-[4px] text-[13px] font-medium focus-outline max-sm:text-[15px]',
          PHONE_TOUCH_REACH_CLASS,
        )}>
        <FoldChevron open={!folded} className="size-[14px] text-hint" />
        {icon === undefined ? null : (
          <span className="flex min-w-[15px] shrink-0 justify-center">
            {icon}
          </span>
        )}
        <span
          title={label}
          className={cn('min-w-0 truncate', attention && 'text-attention')}>
          {shortLabel === undefined ? (
            label
          ) : (
            <>
              <span className="max-sm:hidden">{label}</span>
              <span className="sm:hidden">{shortLabel}</span>
            </>
          )}
        </span>
        {count === null ? null : (
          <span className="shrink-0 font-normal text-hint tabular-nums">
            {count}
          </span>
        )}
      </button>
      {help === undefined ? null : (
        <HelpHint subject={label} reach="past">
          {help}
        </HelpHint>
      )}
      {children === undefined || children === null ? null : (
        <span className="ml-auto flex shrink-0 items-center gap-[8px]">
          {children}
        </span>
      )}
    </header>
  );
}
