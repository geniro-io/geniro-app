import { ChevronRight, Plus } from 'lucide-react';
import type React from 'react';

import { NavListItem } from './nav-list-item';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

/** The people of a team: cards in a grid, and one block of rows on a phone. */
export function PersonGrid({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ul
      aria-label={label}
      data-slot="person-grid"
      className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-[12px] p-0 max-sm:flex max-sm:flex-col max-sm:gap-0 max-sm:divide-y max-sm:divide-border max-sm:overflow-hidden max-sm:rounded-card max-sm:bg-card max-sm:shadow-panel-sm">
      {children}
    </ul>
  );
}

/**
 * One person: the face, the name over the job, and under them `foot`, what
 * they run on. On a phone the foot stands at the right, or on a line of its own
 * under the job where the whole name leaves it no room. The whole card opens
 * them; a control in the foot keeps its own press.
 */
export function PersonCard({
  label,
  onOpen,
  avatar,
  name,
  job,
  mark,
  jobTitle,
  foot,
  selected = false,
  data,
}: {
  /** The accessible name of the card's press, `Open Tess`. */
  label: string;
  onOpen: () => void;
  /** The face at the size the layout asks for. */
  avatar: (size: 40 | 44) => React.ReactNode;
  name: string;
  job?: string;
  /** Follows the job and is never cut with it: " · lead". */
  mark?: string;
  jobTitle?: string;
  foot?: React.ReactNode;
  selected?: boolean;
  data?: Readonly<Record<`data-${string}`, string>>;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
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
      className={cn(
        'min-w-0 rounded-card bg-card p-[14px] shadow-panel-sm transition-colors duration-fast ease-standard is-hover:bg-accent/50 max-sm:min-h-[60px] max-sm:justify-center max-sm:rounded-none max-sm:px-[14px] max-sm:py-[10px] max-sm:shadow-none',
        selected && 'bg-accent is-hover:bg-accent',
      )}
      contentClassName="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-x-[12px] gap-y-[14px] max-sm:flex max-sm:flex-row max-sm:gap-[12px]">
      <span className="flex shrink-0">{avatar(narrow ? 40 : 44)}</span>
      <span className="contents max-sm:flex max-sm:min-w-0 max-sm:flex-1 max-sm:flex-wrap max-sm:items-center max-sm:gap-x-[12px] max-sm:gap-y-[3px]">
        <span className="flex min-w-0 flex-col gap-[3px] max-sm:min-w-[40%] max-sm:flex-auto">
          <span
            title={name}
            className="truncate text-[14px] leading-[20px] font-semibold max-sm:text-[15px] max-sm:leading-[1.45] max-sm:font-medium">
            {name}
          </span>
          {job || mark ? (
            <span
              title={jobTitle}
              className="flex min-w-0 text-[12px] leading-[17px] text-muted-foreground max-sm:w-0 max-sm:min-w-full max-sm:text-[13px] max-sm:leading-[1.45]">
              <span className="truncate">{job}</span>
              {mark ? (
                <span className="shrink-0 whitespace-pre">{mark}</span>
              ) : null}
            </span>
          ) : null}
        </span>
        <span
          data-slot="person-foot"
          className="col-span-2 flex h-[17px] min-w-0 items-center gap-[6px] text-[12px] text-muted-foreground max-sm:h-auto max-sm:text-[14px]">
          {foot}
        </span>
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
        className="flex min-h-[103px] w-full cursor-pointer items-center justify-center gap-[6px] rounded-card border border-dashed border-field-border text-[13px] font-medium text-muted-foreground transition-colors duration-fast ease-standard is-hover:bg-accent/50 is-hover:text-foreground focus-outline max-sm:min-h-[52px] max-sm:justify-start max-sm:rounded-none max-sm:border-0 max-sm:px-[14px] max-sm:text-[15px] max-sm:focus-visible:outline-offset-[-2px]"
        onClick={onAdd}>
        <Plus aria-hidden="true" className="size-[14px] shrink-0" />
        {label}
      </button>
      {children}
    </li>
  );
}
