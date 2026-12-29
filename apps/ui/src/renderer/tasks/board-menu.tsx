import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState } from 'react';

import { useLiveValueFact, useOwnLiveValue } from '../components/live-value';
import { SearchField } from '../components/search-panel';
import { BottomSheet } from '../components/ui/bottom-sheet';
import { Menu, type MenuGroup, type MenuItem } from '../components/ui/menu';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';

/** `trailing` stands at the end of a sheet's row; a panel has no room for it. */
export type BoardMenuGroup = Omit<MenuGroup, 'items'> & {
  items: (MenuItem & { trailing?: React.ReactNode })[];
};

export interface BoardMenuTrigger {
  ref: React.RefObject<HTMLButtonElement | null>;
  onClick: () => void;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
  'data-menu-trigger': true;
}

/** A menu of the board: a panel at its trigger, a bottom sheet on a phone, where a second level takes the sheet over. */
export function BoardMenu({
  label,
  groups,
  onSelect,
  trigger,
  align = 'end',
  stayOpen = false,
  search,
  foot,
}: {
  label: string;
  groups: BoardMenuGroup[];
  onSelect: (value: string) => void;
  trigger: (props: BoardMenuTrigger) => React.ReactNode;
  align?: 'start' | 'end';
  /** Picks that toggle: the menu stays for the next one. */
  stayOpen?: boolean;
  /** Given, the sheet's choices can be searched; its actions stay. */
  search?: string;
  /** Facts under the rows, read and never pressed. */
  foot?: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement | null>(null);
  const phone = useNarrowViewport();
  const [level, setLevel] = useState<MenuItem | null>(null);
  const close = (): void => {
    setOpen(false);
    setLevel(null);
  };
  const pick = (value: string, closes: boolean): void => {
    if (closes) {
      close();
    }
    onSelect(value);
  };
  return (
    <>
      {trigger({
        ref,
        onClick: () => setOpen((current) => !current),
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'data-menu-trigger': true,
      })}
      {phone ? (
        <BottomSheet
          open={open}
          onClose={close}
          title={level?.label ?? label}
          done={stayOpen}>
          {level === null ? null : (
            <button
              type="button"
              onClick={() => setLevel(null)}
              className="flex min-h-touch w-full cursor-pointer items-center gap-[8px] rounded-card px-[12px] text-left text-[15px] text-muted-foreground focus-outline">
              <ChevronLeft aria-hidden className="size-[18px]" />
              Back
            </button>
          )}
          <SheetMenu
            groups={level?.submenu ?? groups}
            search={search}
            onSelect={(value, closes) => pick(value, closes || !stayOpen)}
            onOpenLevel={setLevel}
          />
          {foot === undefined || level !== null ? null : (
            <div
              data-slot="menu-foot"
              className="mt-[8px] border-t border-border px-[12px] pt-[12px] pb-[4px] text-[13px] leading-[1.5] break-words text-muted-foreground">
              {foot}
            </div>
          )}
        </BottomSheet>
      ) : (
        <Menu
          open={open}
          groups={groups}
          triggerRef={ref}
          side="bottom"
          align={align}
          anchor="viewport"
          stayOpenOnPick={stayOpen}
          onSelect={(value) => pick(value, !stayOpen)}
          onClose={close}
          foot={foot}
        />
      )}
    </>
  );
}

const SHEET_ROW_PX = 46;

function SheetMenu({
  groups,
  search,
  onSelect,
  onOpenLevel,
}: {
  groups: BoardMenuGroup[];
  search: string | undefined;
  onSelect: (value: string, closes: boolean) => void;
  /** A row with a `submenu` shows its rows in place of these. */
  onOpenLevel: (item: MenuItem) => void;
}): React.JSX.Element {
  const query = useOwnLiveValue('');
  const needle = useLiveValueFact(query, (text) => text.trim().toLowerCase());
  const fits = (item: MenuItem): boolean =>
    item.action === true || item.label.toLowerCase().includes(needle);
  return (
    <div role="menu" className="flex flex-col gap-[8px]">
      {search === undefined ? null : (
        <SearchField
          query={query}
          label={search}
          placeholder={search}
          clearable
          className="mx-[4px] shrink-0"
        />
      )}
      {groups.map((group, index) => (
        <div
          key={group.label ?? index}
          role="group"
          aria-label={group.label}
          style={
            search === undefined
              ? undefined
              : { minHeight: group.items.length * SHEET_ROW_PX }
          }
          className={cn(
            'flex flex-col',
            index > 0 && 'border-t border-border pt-[8px]',
          )}>
          {group.label === undefined ? null : (
            <span className="px-[12px] pt-[4px] pb-[2px] text-[13px] text-hint">
              {group.label}
            </span>
          )}
          {group.items.some(fits) ? null : (
            <span className="px-[12px] py-[12px] text-[15px] text-hint">
              Nothing matches
            </span>
          )}
          {group.items.filter(fits).map((item) => (
            <button
              key={item.value}
              type="button"
              role={
                item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'
              }
              aria-checked={item.checked}
              disabled={item.disabled}
              aria-haspopup={item.submenu === undefined ? undefined : 'menu'}
              onClick={() =>
                item.submenu === undefined
                  ? onSelect(
                      item.value,
                      item.action === true || item.closesMenu === true,
                    )
                  : onOpenLevel(item)
              }
              className={cn(
                'flex min-h-[46px] w-full cursor-pointer items-center gap-[12px] rounded-card px-[12px] py-[6px] text-left text-[15px] text-foreground transition-colors duration-fast ease-standard focus-outline is-hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45',
                item.tone === 'destructive' && 'text-destructive',
              )}>
              {item.icon === undefined ? null : (
                <span className="flex size-[18px] shrink-0 items-center justify-center">
                  {item.icon}
                </span>
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="wrap-anywhere">{item.label}</span>
                {item.subLabel === undefined ? null : (
                  <span className="text-[13px] wrap-anywhere text-muted-foreground">
                    {item.subLabel}
                  </span>
                )}
              </span>
              {item.hint === undefined ? null : (
                <span className="shrink-0 text-[13px] text-hint">
                  {item.hint}
                </span>
              )}
              {item.trailing ?? null}
              {item.submenu === undefined ? null : (
                <ChevronRight
                  aria-hidden
                  className="size-[16px] shrink-0 text-hint"
                />
              )}
              {item.checked === true ? (
                <Check
                  aria-hidden
                  className="size-[16px] shrink-0 text-muted-foreground"
                />
              ) : null}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
