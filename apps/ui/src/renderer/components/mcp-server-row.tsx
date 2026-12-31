import { useState } from 'react';

import { McpServerIcon } from './mcp-server-icon';
import type { McpTone } from './mcp-server-labels';
import { McpStatusWord } from './mcp-status-word';
import { cn } from './ui/utils';

/** A row's press: what opens its details, and whether they are open in place. */
export interface McpServerRowOpen {
  title: string;
  onPress: () => void;
  /** Set where the details open under the row rather than in a panel. */
  expanded?: boolean;
}

export interface McpServerRowProps {
  slot: string;
  name: string;
  /** The one state, and its mark. */
  tone: McpTone;
  /** Null where the lines under the row say it, one for each account. */
  word: string | null;
  /** Where it works or comes from, muted after the state. */
  note?: React.ReactNode;
  /** The whole reason behind the state, read on hover; the state and its note by default. */
  stateTitle?: string;
  /** Off here: its name reads quieter. */
  dim?: boolean;
  /** Another connection of the same name replaces it here. */
  struck?: boolean;
  open?: McpServerRowOpen;
  /** The one action that moves a connection that waits on the user. */
  fix?: React.ReactNode;
  /** The fix is several buttons (a sign-in under way), which a phone draws on a line of their own. */
  wideFix?: boolean;
  /** The switch, always last. */
  control?: React.ReactNode;
  data?: Record<`data-${string}`, string>;
  /**
   * Stands under a `GroupBar`: on one line in columns where its
   * `@container/connections` is 760px wide or more, in two lines below that.
   */
  inline?: boolean;
  /** What a window was opened for: it keeps the hover ground. */
  marked?: boolean;
  /** Drawn under the row: its details opened in place. */
  children?: React.ReactNode;
}

/** On one line the fix keeps its room on every row, so the columns before it line up. */
const INLINE_FIX_CLASS = 'shrink-0 @[760px]/connections:min-w-[116px]';

/**
 * One connection, the same on every surface that lists them: its mark and
 * name, its one state in words under it, the one button that fixes it, and its
 * switch last. A press on the name opens its details. A long name wraps whole on
 * a phone, where its state does too, and under a `GroupBar`.
 */
export function McpServerRow({
  slot,
  name,
  tone,
  word,
  note = null,
  stateTitle,
  dim = false,
  struck = false,
  open,
  fix,
  wideFix = false,
  control,
  data,
  inline = false,
  marked = false,
  children,
}: McpServerRowProps): React.JSX.Element {
  // Once pressed a row never gets shorter, so a fix whose button goes moves nothing under it.
  const [heldHeight, setHeldHeight] = useState(0);
  const lead = (
    <>
      <McpServerIcon
        name={name}
        size={28}
        className={
          inline
            ? '@[760px]/connections:size-[20px] @[760px]/connections:rounded-[5px] @[760px]/connections:text-[10.5px]'
            : undefined
        }
      />
      <span
        className={cn(
          'flex min-w-0 flex-1 flex-col gap-[1px]',
          inline &&
            '@[760px]/connections:grid @[760px]/connections:grid-cols-[minmax(0,4fr)_minmax(0,4fr)_minmax(0,5fr)] @[760px]/connections:items-center @[760px]/connections:gap-[12px]',
        )}>
        <span
          title={name}
          data-slot="mcp-server-name"
          className={cn(
            'truncate text-[13px] leading-[18px] font-medium max-sm:text-[15px] max-sm:leading-[20px] max-sm:whitespace-normal max-sm:wrap-anywhere',
            inline &&
              'whitespace-normal wrap-anywhere @[760px]/connections:whitespace-nowrap',
            (dim || struck) && 'text-muted-foreground',
            struck && 'line-through',
          )}>
          {name}
        </span>
        {word === null ? null : (
          <span
            data-slot="mcp-row-state"
            title={
              stateTitle ??
              (typeof note === 'string' ? `${word} · ${note}` : word)
            }
            className="flex min-w-0">
            <McpStatusWord
              tone={tone}
              word={word}
              note={note}
              noteClassName={inline ? '@[760px]/connections:hidden' : undefined}
            />
          </span>
        )}
        {inline && note !== null ? (
          <span
            title={typeof note === 'string' ? note : undefined}
            className="hidden truncate text-[12.5px] leading-[18px] text-muted-foreground @[760px]/connections:block">
            {note}
          </span>
        ) : null}
      </span>
    </>
  );
  const leadClass = cn(
    '-my-[4px] flex min-w-0 flex-1 items-center gap-[12px] rounded-control py-[4px] text-left',
    inline && '@[760px]/connections:gap-[8px]',
  );
  return (
    <li
      data-slot={slot}
      data-mcp-server={name}
      {...data}
      className={cn(
        'flex min-w-0 flex-col has-[+[data-slot=mcp-login-slot]]:border-b-0!',
        marked && 'scroll-my-[140px] bg-accent',
      )}>
      <div
        data-slot="mcp-row-line"
        style={heldHeight === 0 ? undefined : { minHeight: heldHeight }}
        onClickCapture={(event) =>
          setHeldHeight(event.currentTarget.offsetHeight)
        }
        className={cn(
          'flex min-h-[54px] min-w-0 items-center gap-[12px] px-[14px] py-[8px] max-sm:min-h-[60px] max-sm:gap-[8px]',
          wideFix && 'max-sm:flex-wrap',
          inline &&
            'rounded-control transition-colors duration-fast ease-standard is-hover:bg-accent/55 max-sm:rounded-none max-sm:px-[16px] @[760px]/connections:min-h-[40px] @[760px]/connections:py-[4px] @[760px]/connections:pr-[10px] @[760px]/connections:pl-[34px]',
        )}>
        {open === undefined ? (
          <span className={leadClass}>{lead}</span>
        ) : (
          <button
            type="button"
            title={open.title}
            aria-expanded={open.expanded}
            onClick={open.onPress}
            className={cn(leadClass, 'cursor-pointer focus-outline')}>
            {lead}
          </button>
        )}
        {fix === undefined || fix === null ? (
          inline ? (
            <span
              aria-hidden="true"
              className={cn(
                'hidden @[760px]/connections:block',
                INLINE_FIX_CLASS,
              )}
            />
          ) : null
        ) : (
          <span
            data-slot="mcp-row-fix"
            className={cn(
              'flex shrink-0 items-center gap-[6px]',
              inline && ['@[760px]/connections:justify-end', INLINE_FIX_CLASS],
              wideFix &&
                'max-sm:order-last max-sm:w-full max-sm:flex-wrap max-sm:pl-[40px]',
            )}>
            {fix}
          </span>
        )}
        {control === undefined || control === null ? null : (
          <span
            data-slot="mcp-row-control"
            className="flex shrink-0 items-center justify-end">
            {control}
          </span>
        )}
      </div>
      {children}
    </li>
  );
}
