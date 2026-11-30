import type React from 'react';

import { CARD_HOVER_CLASS } from './card-hover';
import { NavListItem } from './nav-list-item';
import { cn } from './ui/utils';

/** The grid the library cards stand in: three columns 12 apart, one on a phone. */
export const LIBRARY_GRID_CLASS =
  'm-0 grid list-none grid-cols-3 gap-[12px] p-0 max-lg:grid-cols-2 max-sm:grid-cols-1';

/**
 * One card of a library (teams, projects): a tonal block, radius 10, padding
 * 14/16, rows 8 apart. The top row holds `top` (a portrait stack, or a
 * project's dot, name and key) and at its right `aside` (a pill or a tag);
 * `menu` (the ⋯) takes the aside's slot while the card is hovered or holds
 * focus, so nothing moves. Then the `title` (14/600, cut with an ellipsis),
 * a `sub` line, the description over two lines (its height kept when it is
 * shorter; "No description" when there is none) and the footer: `footer` at
 * the left, `footerAside` at the right, 12px in the hint colour. The whole
 * card opens the item (`NavListItem`); hover is a tint only.
 */
export function LibraryCard({
  label,
  onOpen,
  top,
  aside,
  menu,
  title,
  sub,
  description,
  footer,
  footerAside,
  omitEmptyDescriptionBelowSm = false,
  data,
}: {
  /** The accessible name of the card's press, `Open Dev Team`. */
  label: string;
  onOpen: () => void;
  top: React.ReactNode;
  aside?: React.ReactNode;
  menu?: React.ReactNode;
  title?: React.ReactNode;
  sub?: React.ReactNode;
  description: string | null;
  footer?: React.ReactNode;
  footerAside?: React.ReactNode;
  /** On a phone, a card with no description drops its description line instead of reserving two. */
  omitEmptyDescriptionBelowSm?: boolean;
  data?: Readonly<Record<`data-${string}`, string>>;
}): React.JSX.Element {
  const hasMenu = menu !== undefined && menu !== null;
  return (
    <NavListItem
      active={false}
      activateLabel={label}
      onActivate={onOpen}
      data={{ 'data-slot': 'library-card', ...data }}
      className={cn(
        'group/card min-w-0 rounded-card bg-card px-[16px] py-[14px] is-hover:bg-accent/50',
        CARD_HOVER_CLASS,
      )}
      contentClassName="gap-[7px]">
      <div className="flex min-h-[28px] min-w-0 items-center gap-[8px]">
        <div className="flex min-w-0 flex-1 items-center gap-[8px]">{top}</div>
        <div className="grid shrink-0 items-center justify-items-end">
          {aside === undefined || aside === null ? null : (
            <div
              className={cn(
                'col-start-1 row-start-1 flex items-center transition-opacity duration-fast ease-standard',
                hasMenu &&
                  'group-hover/card:opacity-0 group-focus-within/card:opacity-0',
              )}>
              {aside}
            </div>
          )}
          {hasMenu ? (
            <div
              data-slot="library-card-menu"
              className="col-start-1 row-start-1 flex items-center opacity-0 transition-opacity duration-fast ease-standard group-hover/card:opacity-100 group-focus-within/card:opacity-100">
              {menu}
            </div>
          ) : null}
        </div>
      </div>
      {title === undefined && sub === undefined ? null : (
        <div className="flex min-w-0 flex-col gap-[6px]">
          {title === undefined ? null : (
            <h3 className="min-w-0 truncate text-[14px] leading-[20px] font-semibold">
              {title}
            </h3>
          )}
          {sub === undefined ? null : <div className="min-w-0">{sub}</div>}
        </div>
      )}
      {(() => {
        const empty = description === null || description === '';
        const paragraph = (
          <p
            className={cn(
              'line-clamp-2 min-h-[36px] text-[12.5px] leading-[1.45]',
              empty ? 'text-hint' : 'text-muted-foreground',
            )}>
            {empty ? 'No description' : description}
          </p>
        );
        return omitEmptyDescriptionBelowSm && empty ? (
          <div className="max-sm:hidden">{paragraph}</div>
        ) : (
          paragraph
        );
      })()}
      <div className="mt-[2px] flex min-h-[20px] min-w-0 items-center gap-[8px] text-[12px] text-hint tabular-nums">
        <div className="flex min-w-0 flex-1 items-center gap-[8px] truncate">
          {footer}
        </div>
        {footerAside === undefined || footerAside === null ? null : (
          <div className="flex shrink-0 items-center gap-[8px]">
            {footerAside}
          </div>
        )}
      </div>
    </NavListItem>
  );
}
