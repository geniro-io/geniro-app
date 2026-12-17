import { FileText, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { formatTokens } from '../chats/agent-activity';
import { ErrorText } from './error-text';
import { ExpandableTextarea } from './expandable-textarea';
import { ReadOnlyText } from './read-only-text';
import { SettingsList } from './settings-panel';
import { Button } from './ui/button';
import { FoldChevron } from './ui/fold-chevron';
import { Input } from './ui/input';
import { cn } from './ui/utils';

/** A refusal about one field of a block, shown under that field. */
export interface InstructionBlockIssue {
  field: 'title' | 'text';
  message: string;
}

/** A block's measured size: its own text, as the daemon counted it. */
export interface InstructionBlockMeasure {
  chars: number;
  approxTokens: number;
}

const FLAT_FIELD =
  'border-transparent bg-muted/40 shadow-none hover:border-field-border focus-visible:border-field-border';

function firstLineOf(text: string): string {
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}

/**
 * One block of instructions as a row of its list. Shut, it is the document
 * icon, its title over its first line, the `summary` (an audience tag or the
 * avatars that carry it), its size and a chevron; a press opens it. Open, it
 * is the title field, `headerExtra` (the audience pick), the text, the size
 * with `carriedBy` and Delete block in the destructive text. A block that
 * is still empty opens by itself.
 */
export function InstructionBlockCard({
  id,
  title,
  text,
  issues = [],
  size,
  sizeTitle,
  carriedBy,
  summary,
  headerExtra,
  children,
  open,
  defaultOpen,
  onOpenChange,
  onTitleChange,
  onTextChange,
  onRemove,
  fixedTitle = false,
  removeLabel = 'Delete block',
}: {
  id: string;
  title: string;
  /** The title names what the block is (a member's extra text) and is not edited here. */
  fixedTitle?: boolean;
  removeLabel?: string;
  text: string;
  issues?: readonly InstructionBlockIssue[];
  size?: InstructionBlockMeasure;
  /** The tooltip on the size, saying who carries the block. */
  sizeTitle?: string;
  /** What carries the block, after its size when open: "carried by 4 members". */
  carriedBy?: React.ReactNode;
  /** Shut, at the row's right: the audience tag or the avatars. */
  summary?: React.ReactNode;
  headerExtra?: React.ReactNode;
  children?: React.ReactNode;
  /** Controlled open state; absent, the row keeps its own. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onTitleChange: (title: string) => void;
  onTextChange: (text: string) => void;
  onRemove: () => void;
}): React.JSX.Element {
  const [ownOpen, setOwnOpen] = useState(
    defaultOpen ?? (title.trim() === '' && text.trim() === ''),
  );
  const isOpen = open ?? ownOpen;
  const setOpen = (next: boolean): void => {
    if (open === undefined) {
      setOwnOpen(next);
    }
    onOpenChange?.(next);
  };
  const name = title.trim() || 'Untitled block';
  const at = (field: InstructionBlockIssue['field']): InstructionBlockIssue[] =>
    issues.filter((issue) => issue.field === field);
  const sizeText =
    size === undefined || size.chars === 0
      ? null
      : `~${formatTokens(size.approxTokens)}`;

  if (!isOpen) {
    const problem = issues[0]?.message ?? null;
    return (
      <li
        data-slot="block-card"
        data-block-id={id}
        data-open="false"
        className="flex">
        <button
          type="button"
          aria-expanded={false}
          className="flex min-h-row w-full min-w-0 items-center gap-[12px] px-[12px] py-[9px] text-left transition-colors duration-fast ease-standard is-hover:bg-accent/50 focus-outline max-sm:grid max-sm:grid-cols-[16px_minmax(0,1fr)_auto_auto] max-sm:gap-y-[6px]"
          onClick={() => setOpen(true)}>
          <FileText
            aria-hidden="true"
            className="size-[16px] shrink-0 text-muted-foreground max-sm:row-start-1"
          />
          <span className="flex min-w-0 flex-1 flex-col gap-[2px] max-sm:col-start-2 max-sm:row-start-1">
            <span className="truncate text-[13px] leading-[18px] font-medium">
              {name}
            </span>
            {problem !== null || firstLineOf(text) !== '' ? (
              <span
                data-slot="block-first-line"
                className={cn(
                  'truncate text-[12.5px] leading-[17px]',
                  problem === null
                    ? 'text-muted-foreground'
                    : 'text-destructive',
                )}>
                {problem ?? firstLineOf(text)}
              </span>
            ) : null}
          </span>
          {summary === undefined || summary === null ? null : (
            <span className="flex shrink-0 items-center max-sm:col-start-2 max-sm:row-start-2 max-sm:min-w-0 max-sm:justify-self-start [&>*]:max-w-full">
              {summary}
            </span>
          )}
          {sizeText === null ? null : (
            <span
              data-slot="block-tokens"
              title={sizeTitle}
              className="shrink-0 text-[12px] whitespace-nowrap text-hint tabular-nums max-sm:col-start-3 max-sm:row-start-1">
              {sizeText}
            </span>
          )}
          <FoldChevron
            open={false}
            className="size-[14px] text-hint max-sm:col-start-4 max-sm:row-start-1"
          />
        </button>
      </li>
    );
  }

  const footnote = [
    sizeText === null ? null : `${sizeText} tokens`,
    carriedBy,
  ].filter(
    (part): part is string | React.ReactElement =>
      part !== null && part !== undefined && part !== false,
  );

  return (
    <li
      data-slot="block-card"
      data-block-id={id}
      data-open="true"
      className="flex flex-col gap-[10px] px-[12px] py-[10px]">
      <div className="flex items-center gap-[8px]">
        {fixedTitle ? (
          <span className="min-w-0 flex-1 truncate px-[10px] text-[13px] leading-[32px] font-medium">
            {name}
          </span>
        ) : (
          <Input
            id={`block-${id}-title`}
            aria-label="Block title"
            value={title}
            placeholder="Untitled block"
            aria-invalid={at('title').length > 0 || undefined}
            className={cn('flex-1 text-[13px] font-medium', FLAT_FIELD)}
            onChange={(event) => onTitleChange(event.target.value)}
          />
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Shut block"
          title="Shut block"
          onClick={() => setOpen(false)}>
          <FoldChevron open />
        </Button>
      </div>
      {at('title').map((issue) => (
        <ErrorText key={issue.message} className="text-xs">
          {issue.message}
        </ErrorText>
      ))}
      {headerExtra === undefined ? null : (
        <div className="flex min-w-0 flex-wrap items-center gap-[8px]">
          {headerExtra}
        </div>
      )}
      {children}
      <div className="[&_textarea]:border-transparent [&_textarea]:bg-muted/40 [&_textarea]:shadow-none [&_textarea:focus-visible]:border-field-border [&_textarea:hover]:border-field-border">
        <ExpandableTextarea
          id={`block-${id}-text`}
          title={name}
          ariaLabel="Block text"
          value={text}
          rows={3}
          invalid={at('text').length > 0 || undefined}
          placeholder="Prefer short sentences. Cite the files you changed."
          onChange={onTextChange}
        />
      </div>
      {at('text').map((issue) => (
        <ErrorText key={issue.message} className="text-xs">
          {issue.message}
        </ErrorText>
      ))}
      <div className="flex items-center gap-[12px] text-[12px] text-hint tabular-nums">
        <span
          data-slot="block-footnote"
          title={sizeTitle}
          className="min-w-0 max-sm:whitespace-normal sm:truncate">
          {footnote.map((part, index) => (
            <span key={index}>
              {index > 0 ? ' · ' : null}
              {part}
            </span>
          ))}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto shrink-0 text-destructive"
          onClick={onRemove}>
          <Trash2 aria-hidden="true" className="size-[14px]" />
          {removeLabel}
        </Button>
      </div>
    </li>
  );
}

/**
 * One block shown as it stands, editable elsewhere: its title, a tag saying
 * where it lives, its size and the first lines of its text, the whole of it
 * in a read-only window. `children` sits under the title.
 */
export function ReadOnlyInstructionBlockCard({
  id,
  title,
  text,
  tag,
  size,
  sizeTitle,
  children,
}: {
  id: string;
  title: string;
  text: string;
  tag?: React.ReactNode;
  size?: InstructionBlockMeasure;
  sizeTitle?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const name = title.trim() || 'Untitled block';
  return (
    <li
      data-slot="block-card"
      data-block-id={id}
      data-read-only="true"
      className="flex flex-col gap-[8px] px-[12px] py-[10px]">
      <div className="flex min-w-0 items-center gap-[8px]">
        <FileText
          aria-hidden="true"
          className="size-[16px] shrink-0 text-muted-foreground"
        />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
          {name}
        </span>
        {size === undefined || size.chars === 0 ? null : (
          <span
            data-slot="block-tokens"
            title={sizeTitle}
            className="shrink-0 text-[12px] whitespace-nowrap text-hint tabular-nums">
            ~{formatTokens(size.approxTokens)} tokens
          </span>
        )}
        {tag}
      </div>
      {children}
      <ReadOnlyText title={name} text={text} slot="block-text" />
    </li>
  );
}

/** The blocks as one list of rows, a line when there are none, and the add button when blocks can be added here. */
export function InstructionBlockList({
  empty,
  emptyLabel,
  onAdd,
  addLabel = 'Add instruction block',
  children,
}: {
  empty: boolean;
  emptyLabel: string;
  onAdd?: () => void;
  addLabel?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div data-slot="instructions-card" className="flex flex-col gap-[8px]">
      {empty ? (
        <p className="m-0 text-[12.5px] text-muted-foreground">{emptyLabel}</p>
      ) : (
        <SettingsList className="overflow-hidden">{children}</SettingsList>
      )}
      {onAdd === undefined ? null : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start gap-[6px] rounded-control text-muted-foreground"
          onClick={onAdd}>
          <Plus aria-hidden="true" />
          {addLabel}
        </Button>
      )}
    </div>
  );
}
