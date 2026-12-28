import { ChevronRight } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';

import { SwitchMark } from '../components/ui/switch';
import { cn } from '../components/ui/utils';
import { ChatLink } from './browser/chat-link';

export const DETAILS_ROW_CLASS =
  'flex min-h-[34px] w-full min-w-0 items-center gap-[10px] rounded-none px-[12px] text-left text-[13px] font-normal text-foreground no-underline max-sm:min-h-[52px] max-sm:gap-[12px] max-sm:px-[14px] max-sm:text-[16px]';
export const DETAILS_PRESS_CLASS =
  'cursor-pointer transition-colors duration-fast ease-standard focus-outline-inset is-hover:bg-accent disabled:cursor-default disabled:bg-transparent';

/** The glyph box every row of the Details starts with, so their words stand in one line. */
export const DETAILS_ICON_CLASS =
  'flex size-[16px] shrink-0 items-center justify-center text-muted-foreground max-sm:size-[20px] [&>svg]:size-[16px] max-sm:[&>svg]:size-[20px]';

/** A list inside a card, its rows apart as the card's own are. */
export const DETAILS_LIST_CLASS =
  'm-0 flex list-none flex-col p-0 max-sm:[&>li+li]:border-t max-sm:[&>li+li]:border-border';

/** A row's ground reaches the card's edges, and the first and the last row take its corners: the card clips nothing, since a readout may open out of it. */
const GROUP_CORNERS_CLASS =
  '[&>:first-child]:rounded-t-card [&>:first-child>:first-child]:rounded-t-card [&>:last-child]:rounded-b-card [&>:last-child>:last-child]:rounded-b-card [&>:last-child>button]:rounded-b-card';

/** A white card of rows in the Details; one with nothing in it is not drawn. */
export function DetailsGroup({
  label,
  slot,
  className,
  children,
}: {
  /** Names the group for assistive tech. */
  label?: string;
  slot?: string;
  className?: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      role={label === undefined ? undefined : 'group'}
      aria-label={label}
      data-slot={slot ?? 'details-group'}
      className={cn(
        'flex shrink-0 flex-col rounded-card bg-card shadow-panel-sm empty:hidden max-sm:overflow-hidden max-sm:[&>*+*]:border-t max-sm:[&>*+*]:border-border',
        GROUP_CORNERS_CLASS,
        className,
      )}>
      {children}
    </div>
  );
}

/** A value that may be a path: it breaks after a slash before it breaks a word. */
export function PathWords({ text }: { text: string }): React.JSX.Element {
  return (
    <>
      {text.split(/(?<=\/)/).map((part, index) => (
        <Fragment key={index}>
          {part}
          <wbr />
        </Fragment>
      ))}
    </>
  );
}

/** A line that only states a fact, its value whole and selectable, a line each. */
export function DetailsFact({
  slot,
  icon,
  label,
  values,
}: {
  slot: string;
  icon: ReactNode;
  label: string;
  values: readonly string[];
}): React.JSX.Element {
  return (
    <div
      data-slot={slot}
      className={cn(DETAILS_ROW_CLASS, 'cursor-default py-[7px]')}>
      <span className={DETAILS_ICON_CLASS}>{icon}</span>
      <span className="shrink-0">{label}</span>
      <span className="ml-auto flex min-w-0 flex-col text-right text-[12.5px] break-words text-muted-foreground select-text max-sm:text-[15px]">
        {values.map((value) => (
          <span key={value}>
            <PathWords text={value} />
          </span>
        ))}
      </span>
    </div>
  );
}

function Face({
  icon,
  label,
  value,
  chevron,
  named,
}: {
  icon: ReactNode;
  label: ReactNode;
  value: ReactNode;
  chevron: boolean;
  named: boolean;
}): React.JSX.Element {
  return (
    <>
      <span className={DETAILS_ICON_CLASS}>{icon}</span>
      <span
        className={cn(
          'truncate',
          named ? 'min-w-0 flex-1' : 'max-w-[65%] shrink-0',
        )}>
        {label}
      </span>
      <span
        className={cn(
          'ml-auto flex items-center justify-end gap-[6px] truncate text-right text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums max-sm:text-[15px]',
          named ? 'shrink-0' : 'min-w-0',
        )}>
        {typeof value === 'string' ? (
          <span className="min-w-0 truncate">{value}</span>
        ) : (
          value
        )}
      </span>
      {chevron ? (
        <ChevronRight
          aria-hidden="true"
          className="-mr-[2px] size-[14px] shrink-0 text-hint max-sm:size-[16px]"
        />
      ) : null}
    </>
  );
}

/**
 * One line of the Details: a glyph, a name and what there is of it at the
 * right. A press opens it; without one it states the fact and is dimmed when
 * `disabled`.
 */
export function DetailsRow({
  slot,
  icon,
  label,
  value = null,
  title,
  ariaLabel,
  href,
  onPress,
  chevron = true,
  named = false,
  checked,
  disabled = false,
}: {
  slot: string;
  icon: ReactNode;
  label: ReactNode;
  value?: ReactNode;
  title?: string;
  /** The row's name in full, where its words alone do not say whose it is. */
  ariaLabel?: string;
  /** An address the row leads to, opened as a link of the chat is. */
  href?: string;
  onPress?: () => void;
  /** False for a row that acts at once and opens nothing here. */
  chevron?: boolean;
  /** The label is the thing's own name (a page's title), which takes the row's room before its figure. */
  named?: boolean;
  /** An on/off row, drawn with a switch a press turns. */
  checked?: boolean;
  disabled?: boolean;
}): React.JSX.Element {
  const face = (
    <Face
      icon={icon}
      label={
        checked === undefined ? (
          label
        ) : (
          <span className="max-sm:whitespace-normal">{label}</span>
        )
      }
      value={checked === undefined ? value : <SwitchMark checked={checked} />}
      chevron={chevron && checked === undefined && !disabled}
      named={named || checked !== undefined}
    />
  );
  if (href !== undefined) {
    return (
      <div data-slot={slot} className="flex min-w-0">
        <ChatLink
          href={href}
          title={title}
          aria-label={ariaLabel}
          className={cn(DETAILS_ROW_CLASS, DETAILS_PRESS_CLASS)}>
          {face}
        </ChatLink>
      </div>
    );
  }
  return (
    <button
      type="button"
      role={checked === undefined ? undefined : 'switch'}
      aria-checked={checked}
      data-slot={slot}
      title={title}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onPress}
      className={cn(
        DETAILS_ROW_CLASS,
        DETAILS_PRESS_CLASS,
        disabled && 'text-hint',
      )}>
      {face}
    </button>
  );
}
