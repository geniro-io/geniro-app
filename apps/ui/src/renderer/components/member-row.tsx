import { ChevronRight } from 'lucide-react';
import type React from 'react';

import { NavListItem } from './nav-list-item';
import { cn } from './ui/utils';

/**
 * The face and words every member row draws: the avatar, the name (13/500)
 * with its `marks`, the role line (12.5, secondary) and, under it, any
 * `lines` a caller adds. The role gives way with an ellipsis unless it
 * `wraps`.
 */
function MemberRowLead({
  avatar,
  name,
  marks,
  role,
  wraps = false,
  struck = false,
  lines,
}: {
  avatar: React.ReactNode;
  name: string;
  marks?: React.ReactNode;
  role?: React.ReactNode;
  wraps?: boolean;
  struck?: boolean;
  lines?: React.ReactNode;
}): React.JSX.Element {
  return (
    <>
      <span className={cn('flex shrink-0 items-center', wraps && 'pt-[1px]')}>
        {avatar}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <span
          className={cn(
            'flex min-w-0 items-center gap-[6px]',
            wraps && 'flex-wrap gap-y-[4px]',
          )}>
          <span
            className={cn(
              'min-w-[64px] truncate text-[13px] leading-[18px] font-medium max-sm:text-[15px]',
              wraps &&
                'min-w-0 whitespace-normal break-words max-sm:leading-[22px]',
              struck && 'line-through',
            )}>
            {name}
          </span>
          <span
            className={cn(
              'flex min-w-0 shrink items-center gap-[6px] overflow-hidden max-sm:overflow-x-clip max-sm:overflow-y-visible',
              wraps && 'flex-wrap',
            )}>
            {marks}
          </span>
        </span>
        {role === undefined || role === null || role === '' ? null : (
          <span
            className={cn(
              'truncate text-[12.5px] leading-[17px] text-muted-foreground max-sm:text-[13.5px]',
              wraps && 'whitespace-normal break-words max-sm:leading-[20px]',
            )}>
            {role}
          </span>
        )}
        {lines}
      </span>
    </>
  );
}

/** The cell a member row's size sits in. */
export const MEMBER_ROW_SIZE_CLASS = 'w-[44px] shrink-0 text-right';

/**
 * One member as a row of a block (a `SettingsList` with `overflow-hidden`):
 * padding 9/12, items 12 apart on one centre line — the avatar, the name
 * (13/500) with its `marks` (the lead, a pool, a problem, what a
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
  sizeSlot,
  control,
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
  /** In place of `size`, a part that draws its own {@link MEMBER_ROW_SIZE_CLASS} cell, or nothing. */
  sizeSlot?: React.ReactNode;
  /** A control at the right, before the chevron (a member's model chip); not drawn on a phone, where the row opens the member. */
  control?: React.ReactNode;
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
      <MemberRowLead avatar={avatar} name={name} marks={marks} role={role} />
      <span className="flex min-w-0 shrink-[2] items-center gap-[8px] pl-[8px] text-[12px] whitespace-nowrap text-hint tabular-nums">
        {meta === undefined ? null : (
          <span className="min-w-0 truncate max-sm:hidden">{meta}</span>
        )}
        {size === undefined ? null : (
          <span className={MEMBER_ROW_SIZE_CLASS}>{size}</span>
        )}
        {sizeSlot}
        {control === undefined ? null : (
          <span
            data-slot="member-row-control"
            className="flex max-w-[280px] min-w-0 items-center gap-[6px] text-foreground max-sm:hidden">
            {control}
          </span>
        )}
        <ChevronRight aria-hidden="true" className="size-[14px] shrink-0" />
      </span>
    </NavListItem>
  );
}

/**
 * One member as a row of a block that opens in place rather than navigating —
 * a team card's member: the avatar, the name with its marks, the role (which
 * wraps) and any `lines` under it (what a change sets, a task), and at the
 * right `run` (`claude · sonnet · high`, wrapping past 60% of the row) over
 * `approval`. Below a 480px
 * block the right column moves under the role, on one line. With `children`
 * the row is a disclosure: pressing it shows them under the row. `gone` dims
 * the row and strikes its name.
 */
export function MemberDisclosureRow({
  avatar,
  name,
  marks,
  role,
  lines,
  run,
  approval,
  open = false,
  onToggle,
  gone = false,
  children,
  className,
  ...rest
}: {
  avatar: React.ReactNode;
  name: string;
  marks?: React.ReactNode;
  role?: React.ReactNode;
  lines?: React.ReactNode;
  run?: React.ReactNode;
  approval?: React.ReactNode;
  open?: boolean;
  onToggle?: () => void;
  gone?: boolean;
  /** What the row opens onto; absent, the row is not a press. */
  children?: React.ReactNode;
  className?: string;
} & Omit<React.HTMLAttributes<HTMLLIElement>, 'children'>): React.JSX.Element {
  const press = children !== undefined && children !== null && onToggle;
  const body = (
    <>
      <MemberRowLead
        avatar={avatar}
        name={name}
        marks={marks}
        role={role}
        lines={lines}
        wraps
        struck={gone}
      />
      {run === undefined && approval === undefined ? null : (
        <span className="flex max-w-[60%] min-w-0 shrink-0 flex-col items-end gap-[1px] text-right [overflow-wrap:anywhere] text-[12px] leading-[18px] text-hint tabular-nums @max-[480px]:max-w-full @max-[480px]:basis-full @max-[480px]:flex-row @max-[480px]:flex-wrap @max-[480px]:items-center @max-[480px]:gap-x-[3px] @max-[480px]:pl-[36px] @max-[480px]:text-left">
          {run === undefined ? null : <span>{run}</span>}
          {run === undefined || approval === undefined ? null : (
            <span aria-hidden="true" className="hidden @max-[480px]:inline">
              ·
            </span>
          )}
          {approval === undefined ? null : (
            <span className="text-muted-foreground">{approval}</span>
          )}
        </span>
      )}
    </>
  );
  const rowClass =
    'flex w-full min-w-0 items-start gap-[12px] px-[12px] py-[9px] text-left @max-[480px]:flex-wrap @max-[480px]:gap-y-[2px] @max-[480px]:py-[11px]';
  return (
    <li
      data-slot="member-disclosure-row"
      data-gone={gone || undefined}
      className={cn('flex min-w-0 flex-col', gone && 'opacity-60', className)}
      {...rest}>
      {press ? (
        <button
          type="button"
          aria-expanded={open}
          className={cn(
            rowClass,
            'font-normal transition-colors duration-fast ease-standard is-hover:bg-accent/50 focus-outline',
          )}
          onClick={onToggle}>
          {body}
        </button>
      ) : (
        <div className={rowClass}>{body}</div>
      )}
      {press && open ? (
        <div
          data-slot="member-disclosure-panel"
          className="flex min-w-0 flex-col gap-[6px] pr-[12px] pb-[10px] pl-[48px] text-[12.5px] text-muted-foreground @max-[480px]:pl-[12px]">
          {children}
        </div>
      ) : null}
    </li>
  );
}
