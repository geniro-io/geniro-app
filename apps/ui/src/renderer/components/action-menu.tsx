import { Check } from 'lucide-react';
import { useEffect } from 'react';

import { useLiveValue, useOwnLiveValue } from './live-value';
import { SearchField } from './search-panel';
import { BottomSheet } from './ui/bottom-sheet';
import { matchingGroups, Menu, type MenuGroup } from './ui/menu';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

/**
 * The ⋯ actions of one thing: a menu at its trigger, and on a phone a sheet
 * from the bottom edge with the same rows, each at least 46px.
 */
export function ActionMenu({
  open,
  title,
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
      title={title}
      className={searching ? 'h-[85dvh]' : undefined}>
      {searching ? (
        <div className="sticky top-0 z-[1] bg-card px-[12px] pb-[8px]">
          <SearchField
            query={query}
            label={searchPlaceholder}
            placeholder={searchPlaceholder}
            clearable
          />
        </div>
      ) : null}
      <div role="menu" aria-label={title} className="flex flex-col">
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
                  'flex min-h-[46px] w-full items-center gap-[12px] rounded-card px-[12px] py-[8px] text-left text-[15px] transition-colors duration-fast ease-standard focus-outline is-hover:bg-accent disabled:cursor-not-allowed',
                  item.tone === 'destructive'
                    ? 'text-destructive'
                    : 'text-foreground',
                )}>
                {item.icon === undefined ? null : (
                  <span className="flex shrink-0 text-muted-foreground [&_svg]:size-[18px]">
                    {item.icon}
                  </span>
                )}
                <span
                  className={cn(
                    'flex min-w-0 flex-1 flex-col gap-[1px]',
                    item.disabled && 'opacity-45',
                  )}>
                  <span className="break-words">{item.label}</span>
                  {item.subLabel === undefined ? null : (
                    <span className="text-[13px] break-words text-muted-foreground">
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
