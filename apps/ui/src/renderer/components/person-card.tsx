import { ChevronRight, Plus } from 'lucide-react';
import type React from 'react';

import { CARD_HOVER_CLASS, CARD_PRESS_CLASS } from './card-hover';
import { NavListItem } from './nav-list-item';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

/** The one block a phone draws a list of people or teams in: a hairline between its rows. */
export const PHONE_ROWS_CLASS =
  'max-sm:flex max-sm:flex-col max-sm:gap-0 max-sm:divide-y max-sm:divide-border max-sm:overflow-hidden max-sm:rounded-card max-sm:bg-card max-sm:shadow-panel-sm';

/**
 * People as cards: two to a row, three from 1500px, by the window alone, and
 * each with room for two lines of what they do, so that a panel opening beside
 * them moves none; one a line as a `list`; one block of rows on a phone.
 */
export function PersonGrid({
  label,
  layout = 'grid',
  children,
}: {
  label: string;
  layout?: 'grid' | 'list';
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ul
      aria-label={label}
      data-slot="person-grid"
      className={cn(
        'm-0 list-none p-0',
        layout === 'grid'
          ? 'grid grid-cols-2 gap-[12px] min-[1500px]:grid-cols-3'
          : 'flex flex-col gap-[8px]',
        PHONE_ROWS_CLASS,
      )}>
      {children}
    </ul>
  );
}

/**
 * One person: the face, and beside it the name, two lines of what they do and
 * `foot`, what they run on. The whole card opens them; a control in the foot
 * keeps its own press.
 */
export function PersonCard({
  label,
  onOpen,
  avatar,
  name,
  tag,
  aside,
  job,
  mark,
  jobTitle,
  foot,
  selected = false,
  layout = 'card',
  data,
}: {
  /** The accessible name of the card's press, `Open Tess`. */
  label: string;
  onOpen: () => void;
  /** The face at the size the layout asks for. */
  avatar: (size: 40 | 44) => React.ReactNode;
  name: string;
  /** Right after the name, which gives way to it: the lead's tag. */
  tag?: React.ReactNode;
  /** After the name on its line, and the first to give way: a job title. */
  aside?: string;
  /** What they do, in up to two lines; one while a `mark` follows it. */
  job?: string;
  /** Follows the job and is never cut with it: " · lead". */
  mark?: string;
  jobTitle?: string;
  foot?: React.ReactNode;
  selected?: boolean;
  /** `row` states what they run on after the name, and gives it up in a narrow `team` container. */
  layout?: 'card' | 'row';
  data?: Readonly<Record<`data-${string}`, string>>;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  const row = layout === 'row' && !narrow;
  const footed = foot !== undefined && foot !== null;
  return (
    <NavListItem
      active={false}
      activateLabel={label}
      onActivate={onOpen}
      data={{
        'data-slot': 'person-card',
        ...(selected ? { 'data-selected': 'true' } : {}),
        ...data,
      }}
      activateClassName={cn(
        CARD_PRESS_CLASS,
        'max-sm:focus-visible:outline-offset-[-2px]',
      )}
      className={cn(
        'min-w-0 rounded-card bg-card p-[14px] shadow-panel-sm max-sm:min-h-[64px] max-sm:justify-center max-sm:rounded-none max-sm:px-[14px] max-sm:py-[10px] max-sm:shadow-none',
        row ? 'min-h-[64px] justify-center py-[11px]' : 'min-h-[112px]',
        CARD_HOVER_CLASS,
        'is-hover:[&_[data-slot=tag]]:bg-card',
        selected &&
          'bg-accent ring-1 ring-inset ring-field-border [&_[data-slot=tag]]:bg-card',
      )}
      contentClassName={cn(
        'flex h-full flex-row gap-[12px] max-sm:h-auto max-sm:items-center',
        row && 'h-auto items-center',
      )}>
      <span className="flex shrink-0">{avatar(narrow || row ? 40 : 44)}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className="flex min-w-0 items-baseline gap-[8px] text-[14px] leading-[20px] max-sm:text-[15px] max-sm:leading-[1.45]">
          <span
            title={name}
            className="min-w-0 truncate font-semibold max-sm:font-medium">
            {name}
          </span>
          {tag}
          {aside ? (
            <span
              title={aside}
              className="min-w-[48px] flex-1 shrink-[9999] basis-0 truncate text-[13px] text-muted-foreground">
              {aside}
            </span>
          ) : null}
          {row && footed ? (
            <span
              data-slot="person-foot"
              className="ml-auto flex max-w-[55%] min-w-0 shrink-0 has-data-[slot=member-problem]:max-w-[75%] items-center justify-end gap-[6px] self-center pl-[4px] text-[12px] leading-[17px] text-muted-foreground @min-[640px]/team:@max-[900px]/team:[&_[data-slot=member-model-words]]:hidden">
              {foot}
            </span>
          ) : null}
        </span>
        {job || mark ? (
          <span
            title={jobTitle}
            className="flex min-w-0 text-[13px] leading-[18px] text-muted-foreground">
            <span
              className={cn(
                'min-w-0',
                mark || row ? 'truncate' : 'line-clamp-2 break-words',
              )}>
              {job}
            </span>
            {mark ? (
              <span className="shrink-0 whitespace-pre">{mark}</span>
            ) : null}
          </span>
        ) : null}
        {!footed || row ? null : (
          <span
            data-slot="person-foot"
            className="mt-auto flex min-w-0 items-center gap-[6px] pt-[5px] text-[12px] leading-[17px] text-muted-foreground max-sm:pt-0 max-sm:text-[13px]">
            {foot}
          </span>
        )}
      </span>
      <ChevronRight
        aria-hidden="true"
        className="size-[14px] shrink-0 text-hint sm:hidden"
      />
    </NavListItem>
  );
}

/** The card (a row on a phone) that adds one more person. */
export function AddPersonCard({
  label,
  onAdd,
  triggerRef,
  menuOpen,
  children,
}: {
  label: string;
  onAdd: () => void;
  /** For a card that opens a menu, which goes in `children`. */
  triggerRef?: React.Ref<HTMLButtonElement>;
  menuOpen?: boolean;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <li className="relative flex min-w-0">
      <button
        ref={triggerRef}
        type="button"
        {...(menuOpen === undefined
          ? {}
          : {
              'data-menu-trigger': true,
              'aria-haspopup': 'listbox',
              'aria-expanded': menuOpen,
            })}
        data-slot="add-person"
        className="flex min-h-[112px] w-full cursor-pointer items-center justify-center gap-[6px] rounded-card border border-dashed border-field-border text-[13px] font-medium text-muted-foreground transition-colors duration-fast ease-standard is-hover:bg-accent is-hover:text-foreground focus-outline max-sm:min-h-[52px] max-sm:justify-start max-sm:rounded-none max-sm:border-0 max-sm:px-[14px] max-sm:text-[15px] max-sm:focus-visible:outline-offset-[-2px]"
        onClick={onAdd}>
        <Plus aria-hidden="true" className="size-[14px] shrink-0" />
        {label}
      </button>
      {children}
    </li>
  );
}
