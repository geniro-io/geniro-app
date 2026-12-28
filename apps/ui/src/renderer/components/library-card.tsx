import type React from 'react';

import { CARD_HOVER_CLASS, CARD_PRESS_CLASS } from './card-hover';
import { NavListItem } from './nav-list-item';
import { cn } from './ui/utils';

/** The grid the library cards stand in: as many 300px columns as fit, 12 apart; one on a phone. */
export const LIBRARY_GRID_CLASS =
  'm-0 grid list-none grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-[12px] p-0 max-sm:grid-cols-1';

/**
 * One card of a library (teams, projects): padding 16, rows 12 apart. The top
 * row holds `top` (a portrait stack, or a project's dot and name) and at its
 * right `aside`, which gives way before the name does; `menu` (the ⋯) takes the aside's slot while the card is
 * hovered or holds focus, so nothing moves, and is not drawn on a phone, where
 * the item's own page holds it. Under it the `title`, the item's own
 * `description` in at most two lines, and one `line` of what matters now;
 * `sub` is one line right under the top row, such as who runs a project. A
 * card given a `description`, blank or null too, keeps the room of both lines,
 * so its height never follows the text. The whole card opens the item; hover
 * is a tint only.
 */
export function LibraryCard({
  label,
  onOpen,
  top,
  aside,
  menu,
  sub,
  title,
  description,
  line,
}: {
  /** The accessible name of the card's press, `Open Dev Team`. */
  label: string;
  onOpen: () => void;
  top: React.ReactNode;
  aside?: React.ReactNode;
  menu?: React.ReactNode;
  sub?: React.ReactNode;
  title?: React.ReactNode;
  description?: string | null;
  line: React.ReactNode;
}): React.JSX.Element {
  const about = description?.trim() ?? '';
  const hasMenu = menu !== undefined && menu !== null;
  const hasAside = aside !== undefined && aside !== null;
  return (
    <NavListItem
      active={false}
      activateLabel={label}
      onActivate={onOpen}
      data={{ 'data-slot': 'library-card' }}
      activateClassName={CARD_PRESS_CLASS}
      className={cn(
        'group/card min-w-0 rounded-card bg-card p-[16px] shadow-panel-sm',
        CARD_HOVER_CLASS,
      )}
      contentClassName="gap-[12px]">
      <div className="flex min-h-[20px] min-w-0 items-center gap-[8px]">
        <div className="flex min-w-0 flex-auto items-center gap-[10px]">
          {top}
        </div>
        <div
          className={cn(
            'grid min-w-0 shrink-[999] items-center justify-items-end',
            hasAside && 'min-w-[72px]',
          )}>
          {!hasAside ? null : (
            <div
              className={cn(
                'col-start-1 row-start-1 flex max-w-full min-w-0 items-center transition-opacity duration-fast ease-standard',
                hasMenu &&
                  'sm:group-focus-within/card:opacity-0 sm:group-hover/card:opacity-0',
              )}>
              {aside}
            </div>
          )}
          {hasMenu ? (
            <div
              data-slot="library-card-menu"
              className="col-start-1 row-start-1 -my-[4px] flex items-center opacity-0 transition-opacity duration-fast ease-standard group-focus-within/card:opacity-100 group-hover/card:opacity-100 max-sm:hidden">
              {menu}
            </div>
          ) : null}
        </div>
      </div>
      {sub === undefined ? null : (
        <div
          data-slot="library-card-sub"
          className="-mt-[10px] flex min-w-0 text-[13px] leading-[18px] text-muted-foreground max-sm:text-[15px] max-sm:leading-[1.45]">
          {sub}
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-[4px]">
        {title === undefined ? null : (
          <LibraryCardName>{title}</LibraryCardName>
        )}
        {description === undefined ? null : (
          <p
            data-slot="library-card-description"
            title={about === '' ? undefined : about}
            className="m-0 mb-[4px] line-clamp-2 min-h-[2lh] text-[13px] leading-[18px] wrap-anywhere text-muted-foreground max-sm:text-[15px] max-sm:leading-[1.45]">
            {about}
          </p>
        )}
        <div
          data-slot="library-card-line"
          className="flex min-h-[18px] min-w-0 items-center gap-[14px] text-[13px] leading-[18px] text-muted-foreground tabular-nums max-sm:min-h-[1.45em] max-sm:text-[15px] max-sm:leading-[1.45]">
          {line}
        </div>
      </div>
    </NavListItem>
  );
}

/** The name of what a library card opens. */
export function LibraryCardName({
  whole = false,
  children,
}: {
  /** Never cut, on as many lines as it takes. */
  whole?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <h3
      className={cn(
        'm-0 min-w-0 text-[14px] leading-[20px] font-semibold max-sm:text-[16px] max-sm:leading-[1.45]',
        whole ? 'wrap-anywhere' : 'truncate',
      )}>
      {children}
    </h3>
  );
}
