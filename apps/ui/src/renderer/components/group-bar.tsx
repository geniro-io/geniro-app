import { HelpHint } from './help-hint';
import { FoldChevron } from './ui/fold-chevron';
import { cn } from './ui/utils';

/**
 * The bar over one group of a list: a press anywhere on it folds the group, a "?"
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
  wrap = false,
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
  /** On a phone a long name takes a second line instead of being cut, and the rest stands on the first. */
  wrap?: boolean;
  /** The group's own controls. */
  children?: React.ReactNode;
}): React.JSX.Element {
  // Beside a name of two lines, each of the others is centred on the first.
  const onFirstLine = wrap && 'max-sm:flex max-sm:h-[28px] max-sm:items-center';
  return (
    <header
      data-slot="group-bar"
      className={cn(
        'sticky top-0 z-[2] flex h-[36px] shrink-0 items-center gap-[8px] rounded-control bg-muted pr-[10px] pl-[12px] max-sm:rounded-none max-sm:px-[16px]',
        wrap
          ? 'max-sm:h-auto max-sm:min-h-[44px] max-sm:items-start max-sm:py-[8px]'
          : 'max-sm:h-[44px]',
      )}>
      <button
        type="button"
        aria-expanded={!folded}
        onClick={() => onFold(!folded)}
        className={cn(
          'flex h-[28px] min-w-0 cursor-pointer items-center gap-[8px] rounded-md pr-[4px] text-[13px] font-medium focus-outline after:absolute after:inset-0 max-sm:text-[15px]',
          wrap && 'max-sm:h-auto max-sm:min-h-[28px] max-sm:items-start',
        )}>
        <span className={cn('flex shrink-0', onFirstLine)}>
          <FoldChevron open={!folded} className="size-[14px] text-hint" />
        </span>
        {icon === undefined ? null : (
          <span
            className={cn(
              'flex min-w-[15px] shrink-0 justify-center',
              onFirstLine,
            )}>
            {icon}
          </span>
        )}
        <span
          title={label}
          className={cn(
            'min-w-0',
            wrap
              ? 'sm:truncate max-sm:py-[4px] max-sm:text-left max-sm:leading-[20px] max-sm:[overflow-wrap:anywhere]'
              : 'truncate',
            attention && 'text-attention',
          )}>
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
          <span
            className={cn(
              'shrink-0 font-normal text-hint tabular-nums',
              onFirstLine,
            )}>
            {count}
          </span>
        )}
      </button>
      {help === undefined ? null : (
        <span className={cn('flex shrink-0', onFirstLine)}>
          <HelpHint subject={label} reach="past">
            {help}
          </HelpHint>
        </span>
      )}
      {children === undefined || children === null ? null : (
        <span
          className={cn(
            'ml-auto flex shrink-0 items-center gap-[8px] [&>button]:relative',
            wrap && 'max-sm:h-[28px]',
          )}>
          {children}
        </span>
      )}
    </header>
  );
}
