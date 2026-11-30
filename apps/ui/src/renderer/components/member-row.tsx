import { ChevronRight } from 'lucide-react';
import type React from 'react';

import { NavListItem } from './nav-list-item';
import { cn } from './ui/utils';

/**
 * One member as a row of a block (a `SettingsList` with `overflow-hidden`):
 * padding 9/12, items 12 apart on one centre line — the avatar, the name
 * (13/500) with its `marks` (first message, a pool, a problem, what a
 * project changed) over the role line (12.5, secondary), then at the right
 * the `meta` (`claude · fable`) and the `size` (`~3.3k`) in the hint
 * colour and a chevron. Text gives way with an ellipsis, the role before the
 * name. The whole row opens the member; hover is a tint, the open member
 * keeps the chips tone.
 */
export function MemberRow({
  label,
  onOpen,
  avatar,
  name,
  marks,
  role,
  meta,
  size,
  selected = false,
}: {
  /** The accessible name of the row's press, `Open Tess`. */
  label: string;
  onOpen: () => void;
  avatar: React.ReactNode;
  name: string;
  marks?: React.ReactNode;
  role?: React.ReactNode;
  meta?: React.ReactNode;
  size?: React.ReactNode;
  selected?: boolean;
}): React.JSX.Element {
  return (
    <NavListItem
      active={false}
      activateLabel={label}
      onActivate={onOpen}
      data={{
        'data-slot': 'member-row',
        ...(selected ? { 'data-selected': 'true' } : {}),
      }}
      className={cn(
        'rounded-none px-[12px] py-[9px] transition-colors duration-fast ease-standard is-hover:bg-accent/50 max-sm:py-[11px]',
        selected && 'bg-accent is-hover:bg-accent',
      )}
      contentClassName="flex-row items-center gap-[12px]">
      <span className="flex shrink-0 items-center">{avatar}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <span className="flex min-w-0 items-center gap-[6px]">
          <span className="min-w-[64px] truncate text-[13px] leading-[18px] font-medium max-sm:text-[15px]">
            {name}
          </span>
          <span className="flex min-w-0 shrink items-center gap-[6px] overflow-hidden">
            {marks}
          </span>
        </span>
        {role === undefined || role === null || role === '' ? null : (
          <span className="truncate text-[12.5px] leading-[17px] text-muted-foreground max-sm:text-[13.5px]">
            {role}
          </span>
        )}
      </span>
      <span className="flex min-w-0 shrink-[2] items-center gap-[8px] pl-[8px] text-[12px] whitespace-nowrap text-hint tabular-nums">
        {meta === undefined ? null : (
          <span className="min-w-0 truncate max-sm:hidden">{meta}</span>
        )}
        {size === undefined ? null : (
          <span className="w-[44px] shrink-0 text-right">{size}</span>
        )}
        <ChevronRight aria-hidden="true" className="size-[14px] shrink-0" />
      </span>
    </NavListItem>
  );
}
