import { Pencil, Trash2 } from 'lucide-react';

import { McpServerIcon } from './mcp-server-icon';
import { McpStatusWord } from './mcp-status-word';
import type { StatusTone } from './status-dot';
import { Button } from './ui/button';
import { Tag } from './ui/tag';
import { cn } from './ui/utils';

/** A row's press: what opens its details, and whether they are open in place. */
export interface McpServerRowOpen {
  title: string;
  onPress: () => void;
  /** Set where the details open under the row rather than in a panel. */
  expanded?: boolean;
}

/** Edit and Delete, drawn as icon buttons; an absent one leaves its slot empty. */
export interface McpServerRowEdits {
  onEdit?: () => void;
  editTitle?: string;
  onDelete?: () => void;
  deleteTitle?: string;
}

export interface McpServerRowProps {
  slot: string;
  name: string;
  /** Where the server comes from: Global, This project, Geniro, the CLI. */
  tag?: string | null;
  /** The whole story behind the tag, read on hover; the tag itself by default. */
  tagTitle?: string;
  /** A project's dot before the tag. */
  tagDot?: React.ReactNode;
  /** Draws the tag on a phone too; without it `phonePlace` says where the server comes from. */
  tagOnPhone?: boolean;
  /** The second line of a regular row: its address, or why it waits on the user. */
  line?: string | null;
  lineBad?: boolean;
  /** Ends the line where there is room; the line under a phone row leaves it out. */
  lineTail?: string | null;
  /** Shows the line on a phone too, under the row, two lines at most. */
  lineOnPhone?: boolean;
  /** What a phone says under the row in place of the line. */
  phoneLine?: string | null;
  /** Starts the phone's line: where the server comes from. */
  phonePlace?: string | null;
  /** A quiet fact that stands before the line whatever it says, as where the server is switched off. */
  lineLead?: string | null;
  /** A server that is off here: its name reads quieter. */
  dim?: boolean;
  /** A server another of the same name replaces here. */
  struck?: boolean;
  tone: StatusTone | 'busy';
  word: string;
  /** The whole reason behind the state word, read on hover. */
  stateTitle?: string;
  open?: McpServerRowOpen;
  /** The one action that moves a server that waits on the user. */
  fix?: React.ReactNode;
  /** Present where the surface edits servers at all, so every row keeps the same columns. */
  edits?: McpServerRowEdits;
  /** The switch, always last. */
  control?: React.ReactNode;
  density?: 'regular' | 'compact';
  data?: Record<`data-${string}`, string>;
  /** Drawn under the row: its details opened in place, or a sign-in under way. */
  children?: React.ReactNode;
}

/**
 * One MCP server, the same on every surface that lists them: its mark, name
 * and where it comes from, a line under the name on a regular row, its one
 * fix while it waits on the user, its state in a column of its own (under the
 * name on a phone), Edit and Delete, and its switch last. A press on the name
 * opens its details.
 */
export function McpServerRow({
  slot,
  name,
  tag = null,
  tagTitle,
  tagDot,
  tagOnPhone = true,
  line = null,
  lineBad = false,
  lineTail = null,
  lineOnPhone = false,
  phoneLine: phoneText = null,
  phonePlace = null,
  lineLead = null,
  dim = false,
  struck = false,
  tone,
  word,
  stateTitle,
  open,
  fix,
  edits,
  control,
  density = 'regular',
  data,
  children,
}: McpServerRowProps): React.JSX.Element {
  const compact = density === 'compact';
  const source = (where: string, title?: string): React.ReactNode =>
    tag === null ? null : (
      <Tag
        variant="neutral"
        title={tagTitle ?? title ?? (tag.length > 14 ? tag : undefined)}
        data-slot="mcp-server-source"
        className={cn(where, tagDot !== undefined && 'max-w-[150px]')}>
        {tagDot}
        <span className="min-w-0 truncate">{tag}</span>
      </Tag>
    );
  const wholeLine = [line, lineTail].filter(Boolean).join(' · ');
  const shownLine = compact || wholeLine === '' ? null : wholeLine;
  const reason = lineOnPhone && !compact && line ? line : null;
  const lineText = (text: string): React.ReactNode => (
    <>
      {lineLead === null ? null : `${lineLead} · `}
      <span className={cn(lineBad && 'text-destructive')}>{text}</span>
    </>
  );
  const lead = (
    <>
      <McpServerIcon name={name} size={compact ? 20 : 28} />
      <span
        className={cn(
          'flex min-w-0 flex-1 flex-col',
          compact ? 'gap-0' : 'gap-[2px]',
        )}>
        <span
          data-slot="mcp-server-name-line"
          className={cn(
            'flex min-w-0 items-center',
            compact
              ? 'h-[18px] flex-wrap gap-x-[8px] gap-y-[4px] overflow-hidden'
              : 'gap-[8px]',
          )}>
          <span
            title={name}
            className={cn(
              'min-w-[4ch] truncate',
              compact
                ? 'text-[12.5px]/[18px]'
                : 'text-[13px] font-medium max-sm:break-words max-sm:whitespace-normal',
              (dim || struck) && 'text-muted-foreground',
              struck && 'line-through',
            )}>
            {name}
          </span>
          {source('shrink-0 max-sm:hidden')}
        </span>
        {shownLine === null ? null : (
          <span
            data-slot="mcp-server-line"
            title={lineLead === null ? shownLine : `${lineLead} · ${shownLine}`}
            className={cn(
              'text-[12px] text-muted-foreground max-sm:hidden',
              lineBad ? 'line-clamp-2 break-words' : 'truncate',
            )}>
            {lineText(shownLine)}
          </span>
        )}
        <span
          data-slot="mcp-row-phone-state"
          className="flex h-[18px] min-w-0 flex-wrap items-center gap-x-[8px] gap-y-[4px] overflow-hidden sm:hidden">
          <McpStatusWord
            tone={tone}
            word={word}
            className={cn('min-w-0', compact && 'text-[11.5px]')}
          />
          {tagOnPhone ? source('shrink-0', tag ?? undefined) : null}
        </span>
      </span>
    </>
  );
  const underRow =
    phoneText === null && reason === null ? null : (
      <p
        data-slot="mcp-server-phone-line"
        onClick={open?.onPress}
        className="mb-[8px] line-clamp-2 pr-[14px] pl-[54px] text-[12px] break-words text-muted-foreground sm:hidden">
        {phonePlace === null ? null : (
          <>
            <span className="font-medium text-foreground">{phonePlace}</span>
            {' · '}
          </>
        )}
        {phoneText ?? (reason === null ? null : lineText(reason))}
      </p>
    );
  const leadClass = cn(
    'flex min-w-0 flex-1 items-center text-left',
    compact
      ? 'gap-[8px] rounded-sm py-[4px] focus-outline-inset'
      : '-my-[4px] gap-[12px] rounded-control py-[4px] focus-outline',
  );
  return (
    <li
      data-slot={slot}
      data-mcp-server={name}
      {...data}
      className={cn(
        'flex min-w-0 flex-col',
        compact &&
          'rounded-md transition-colors duration-fast ease-standard is-hover:bg-accent/40',
      )}>
      {/* A phone has no room beside the name for the sign-in note, so it takes a line of its own. */}
      <div
        className={cn(
          'flex min-w-0 items-center max-sm:has-[[data-slot=mcp-sign-in-on-mac]]:flex-wrap max-sm:has-[[data-slot=mcp-sign-in-on-mac]]:gap-y-[2px]',
          compact
            ? 'min-h-[36px] gap-[8px] px-[6px]'
            : 'min-h-row gap-[12px] px-[14px] py-[8px] max-sm:min-h-[56px]',
          !compact &&
            underRow !== null &&
            'max-sm:min-h-[52px] max-sm:pb-[4px]',
        )}>
        {open === undefined ? (
          <span className={leadClass}>{lead}</span>
        ) : (
          <button
            type="button"
            title={open.title}
            aria-expanded={open.expanded}
            onClick={open.onPress}
            className={leadClass}>
            {lead}
          </button>
        )}
        {fix === undefined || fix === null ? null : (
          <span
            data-slot="mcp-row-fix"
            className={cn(
              'flex shrink-0 items-center gap-[6px] max-sm:has-[[data-slot=mcp-sign-in-on-mac]]:order-last max-sm:has-[[data-slot=mcp-sign-in-on-mac]]:w-full',
              compact
                ? 'max-sm:has-[[data-slot=mcp-sign-in-on-mac]]:pl-[28px]'
                : 'max-sm:has-[[data-slot=mcp-sign-in-on-mac]]:pl-[40px]',
            )}>
            {fix}
          </span>
        )}
        <span
          data-slot="mcp-row-state"
          title={stateTitle ?? word}
          className={cn(
            'flex shrink-0 overflow-hidden max-sm:hidden',
            compact ? 'w-[104px]' : 'w-[124px]',
          )}>
          <McpStatusWord
            tone={tone}
            word={word}
            className={compact ? 'text-[11.5px]' : undefined}
          />
        </span>
        {edits === undefined ? null : <RowEdits name={name} edits={edits} />}
        <span
          data-slot="mcp-row-control"
          className={cn(
            'flex shrink-0 items-center justify-end',
            compact ? 'w-[28px]' : 'w-[28px] max-sm:w-[40px]',
          )}>
          {control}
        </span>
      </div>
      {underRow}
      {children}
    </li>
  );
}

function RowEdits({
  name,
  edits,
}: {
  name: string;
  edits: McpServerRowEdits;
}): React.JSX.Element {
  return (
    <span
      data-slot="mcp-row-edits"
      className="flex w-[58px] shrink-0 items-center justify-end gap-[2px] max-sm:hidden">
      {edits.onEdit === undefined ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Edit ${name}`}
          title={edits.editTitle ?? `Edit ${name}`}
          onClick={edits.onEdit}>
          <Pencil aria-hidden="true" />
        </Button>
      )}
      {edits.onDelete === undefined ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Delete ${name}`}
          title={edits.deleteTitle ?? `Delete ${name}`}
          className="is-hover:text-destructive"
          onClick={edits.onDelete}>
          <Trash2 aria-hidden="true" />
        </Button>
      )}
    </span>
  );
}
