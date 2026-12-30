import { Check } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { useLiveValue, useOwnLiveValue } from './live-value';
import { SearchField } from './search-panel';
import { BottomSheet } from './ui/bottom-sheet';
import { matchingGroups, Menu, type MenuGroup } from './ui/menu';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

/** Moves focus to the next item that can be picked, as `Menu`'s arrows move its highlight. */
function moveThroughItems(
  menu: HTMLElement | null,
  event: React.KeyboardEvent<HTMLElement>,
): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const items = [
    ...(menu?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ??
      []),
  ];
  const at = items.findIndex((item) => item === document.activeElement);
  const next =
    event.key === 'ArrowDown' ? at + 1 : (at === -1 ? items.length : at) - 1;
  items[(next + items.length) % items.length]?.focus();
}

/**
 * The ⋯ actions of one thing: a menu at its trigger, and on a phone a sheet
 * from the bottom edge with the same rows, each at least 46px. The arrows move
 * through the items in both.
 */
export function ActionMenu({
  open,
  title,
  wrapTitle = false,
  groups,
  triggerRef,
  align = 'end',
  searchPlaceholder,
  className,
  onSelect,
  onClose,
}: {
  open: boolean;
  /** What the actions are for, the sheet's title. */
  title: string;
  /** Shows the whole title on a phone, for names that may differ only at their end. */
  wrapTitle?: boolean | undefined;
  groups: MenuGroup[];
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  /** The menu's edge at its trigger; the sheet has none. */
  align?: 'start' | 'end';
  /** A search over a long menu. */
  searchPlaceholder?: string | undefined;
  className?: string;
  onSelect: (value: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const phone = useNarrowViewport();
  const query = useOwnLiveValue('');
  const sought = useLiveValue(query);
  useEffect(() => {
    if (open) {
      query.set('');
    }
  }, [open, query]);
  const menuRef = useRef<HTMLDivElement | null>(null);
  if (!phone) {
    return (
      <Menu
        open={open}
        align={align}
        side="bottom"
        anchor="viewport"
        triggerRef={triggerRef}
        className={className}
        groups={groups}
        searchPlaceholder={searchPlaceholder}
        onSelect={onSelect}
        onClose={onClose}
      />
    );
  }
  const searching = searchPlaceholder !== undefined;
  const shown = searching ? matchingGroups(groups, sought) : groups;
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={
        wrapTitle ? (
          <span className="wrap-anywhere whitespace-normal">{title}</span>
        ) : (
          title
        )
      }
      onKeyDown={(event) => moveThroughItems(menuRef.current, event)}
      className={searching ? 'h-[85dvh]' : undefined}>
      {searching ? (
        <div className="sticky top-0 z-[1] bg-card px-[12px] pb-[8px]">
          <SearchField
            query={query}
            label={searchPlaceholder}
            placeholder={searchPlaceholder}
            clearable
            inputClassName="bg-accent"
          />
        </div>
      ) : null}
      <div
        ref={menuRef}
        role="menu"
        aria-label={title}
        className="flex flex-col">
        {shown.map((group, index) => (
          <div
            key={index}
            role="group"
            className={cn(
              'flex flex-col',
              index > 0 && 'mt-[6px] border-t border-border pt-[6px]',
            )}>
            {group.label === undefined ? null : (
              <p className="m-0 px-[12px] py-[4px] text-[13px] text-muted-foreground">
                {group.label}
              </p>
            )}
            {group.items.map((item) => (
              <button
                key={item.value}
                type="button"
                role={
                  item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'
                }
                aria-checked={item.checked}
                aria-busy={item.busy}
                disabled={item.disabled}
                onClick={() => {
                  if (!item.busy) {
                    onSelect(item.value);
                  }
                }}
                className={cn(
                  'flex min-h-[46px] w-full items-center gap-[12px] rounded-card px-[12px] py-[8px] text-left text-[15px] transition-colors duration-fast ease-standard focus-outline-inset is-hover:bg-accent disabled:cursor-not-allowed',
                  item.tone === 'destructive'
                    ? 'text-destructive'
                    : 'text-foreground',
                )}>
                {item.icon === undefined ? null : (
                  <span className="flex shrink-0 text-muted-foreground [&_svg]:size-[18px]">
                    {item.icon}
                  </span>
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-[1px]">
                  <span
                    className={cn(
                      'break-words',
                      item.disabled && 'opacity-45',
                    )}>
                    {item.label}
                  </span>
                  {item.subLabel === undefined ? null : (
                    <span
                      className={cn(
                        'text-[13px] break-words',
                        item.subTone === 'attention'
                          ? 'text-attention'
                          : 'text-muted-foreground',
                      )}>
                      {item.subLabel}
                    </span>
                  )}
                </span>
                {item.hint === undefined ? null : (
                  <span className="max-w-[45%] shrink-0 truncate text-[13px] text-muted-foreground">
                    {item.hint}
                  </span>
                )}
                {item.checked === true ? (
                  <Check
                    aria-hidden="true"
                    className="size-[16px] shrink-0 text-muted-foreground"
                  />
                ) : null}
              </button>
            ))}
            {group.note === undefined ? null : (
              <div className="px-[12px] py-[6px] text-[13px] break-words text-muted-foreground">
                {group.note}
              </div>
            )}
          </div>
        ))}
      </div>
    </BottomSheet>
  );
}
