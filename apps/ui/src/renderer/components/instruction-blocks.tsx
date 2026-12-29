import { FileText, Trash2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';

import { formatTokens } from '../chats/agent-activity';
import { ConfirmActionButton } from './confirm-action-button';
import { ErrorText } from './error-text';
import { ExpandableTextarea } from './expandable-textarea';
import { ReadOnlyText } from './read-only-text';
import { SettingsList } from './settings-panel';
import { Button } from './ui/button';
import { FoldChevron } from './ui/fold-chevron';
import { Textarea } from './ui/textarea';
import { cn } from './ui/utils';
import { VALUE_ROW_CLASS, VALUE_ROW_PRESS_CLASS } from './ui/value-row';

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

/** How much of a text one line of a row can show. */
const PREVIEW_CHARS = 200;

const REMOVE_CLASS = 'ml-auto shrink-0 text-destructive';

const TITLE_BOX =
  'col-start-1 row-start-1 min-h-0 px-[10px] py-[6px] text-[13px] leading-[20px] font-medium whitespace-pre-wrap wrap-anywhere max-sm:text-[16px] max-sm:leading-[22px]';

const oneLine = (text: string): string => text.replaceAll(/\r\n|\r|\n/g, ' ');

/**
 * A block's title, whole on as many lines as it takes: one line of text that
 * wraps, so Enter adds nothing and a pasted line break is a space. The copy
 * under the field gives it its height, where `field-sizing` is unknown too.
 */
function TitleField({
  id,
  noun,
  value,
  invalid,
  onChange,
}: {
  id: string;
  noun: string;
  value: string;
  invalid: boolean;
  onChange: (title: string) => void;
}): React.JSX.Element {
  const shown = oneLine(value);
  return (
    <div className="grid min-w-0 flex-1">
      <span aria-hidden="true" className={cn(TITLE_BOX, 'invisible')}>
        {`${shown}\u200b`}
      </span>
      <Textarea
        id={id}
        rows={1}
        aria-label={noun === 'block' ? 'Block title' : 'Title'}
        value={shown}
        placeholder={`Untitled ${noun}`}
        aria-invalid={invalid || undefined}
        enterKeyHint="done"
        className={cn(TITLE_BOX, 'overflow-hidden', FLAT_FIELD)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
          }
        }}
        onChange={({ target }) => {
          const typed = oneLine(target.value);
          if (typed !== target.value) {
            const caret = target.selectionStart;
            target.value = typed;
            target.setSelectionRange(caret, caret);
          }
          onChange(typed);
        }}
      />
    </div>
  );
}

function firstLineOf(text: string): string {
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}

/**
 * One block of instructions as a row of its list. Shut, it is its title (its
 * first line while it has none), the `summary` (who reads it) and a chevron;
 * what is wrong with it stands under the title. A press opens it. Open, it
 * is the title field, `headerExtra` (the audience pick), the text, the size
 * with `carriedBy` and Delete block in the destructive text, which asks first
 * unless the block holds nothing. A block that is still empty opens by itself.
 * `noun` is what the page calls a block, and `preview` puts the first line of
 * the text under the title of a shut row.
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
  noun = 'block',
  preview = false,
  removeLabel = `Delete ${noun}`,
  tag,
  actions,
}: {
  id: string;
  title: string;
  /** The title names what the block is (a member's extra text) and is not edited here. */
  fixedTitle?: boolean;
  noun?: string;
  preview?: boolean;
  removeLabel?: string;
  text: string;
  issues?: readonly InstructionBlockIssue[];
  size?: InstructionBlockMeasure;
  /** The tooltip on the size, saying who carries the block. */
  sizeTitle?: string;
  /** What carries the block, after its size when open: "carried by 4 members". */
  carriedBy?: React.ReactNode;
  /** Shut, at the row's right: who reads it, in a word or as faces. */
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
  /** What sets the block apart in its list, shown before `summary`. */
  tag?: React.ReactNode;
  /** Presses in place of Delete block, for a block that is not deleted here. */
  actions?: React.ReactNode;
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
  const rowRef = useRef<HTMLButtonElement | null>(null);
  const shutRef = useRef<HTMLButtonElement | null>(null);
  const pressed = useRef(false);
  const toggle = (next: boolean): void => {
    pressed.current = true;
    setOpen(next);
  };
  useLayoutEffect(() => {
    if (pressed.current) {
      pressed.current = false;
      (isOpen ? shutRef : rowRef).current?.focus({ preventScroll: true });
    }
  }, [isOpen]);
  const name = title.trim() || `Untitled ${noun}`;
  const at = (field: InstructionBlockIssue['field']): InstructionBlockIssue[] =>
    issues.filter((issue) => issue.field === field);
  const sizeText =
    size === undefined || size.chars === 0
      ? null
      : `~${formatTokens(size.approxTokens)}`;

  if (!isOpen) {
    const problem = issues[0]?.message ?? null;
    const firstLine = firstLineOf(text);
    const under =
      preview && problem === null && title.trim() !== '' && firstLine !== '';
    return (
      <li
        data-slot="block-card"
        data-block-id={id}
        data-open="false"
        className="flex">
        <button
          ref={rowRef}
          type="button"
          aria-expanded={false}
          className={cn(VALUE_ROW_CLASS, VALUE_ROW_PRESS_CLASS)}
          onClick={() => toggle(true)}>
          <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <span className="truncate max-sm:line-clamp-2 max-sm:whitespace-normal">
              {title.trim() || firstLine || name}
            </span>
            {under ? (
              <span
                data-slot="block-preview"
                className="truncate text-muted-foreground max-sm:text-[13px]">
                {firstLine.slice(0, PREVIEW_CHARS)}
              </span>
            ) : null}
            {problem === null ? null : (
              <span
                data-slot="block-problem"
                className="truncate text-destructive max-sm:text-[13px]">
                {problem}
              </span>
            )}
          </span>
          {tag}
          {summary === undefined || summary === null ? null : (
            <span className="flex max-w-[50%] shrink-0 items-center text-muted-foreground">
              {summary}
            </span>
          )}
          <FoldChevron
            open={false}
            className="size-[14px] shrink-0 text-hint"
          />
        </button>
      </li>
    );
  }

  const empty = text.trim() === '' && (fixedTitle || title.trim() === '');
  const remove = (
    <>
      <Trash2 aria-hidden="true" className="size-[14px]" />
      {removeLabel}
    </>
  );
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
          <span className="min-w-0 flex-1 px-[10px] py-[6px] text-[13px] leading-[20px] font-medium wrap-anywhere">
            {name}
          </span>
        ) : (
          <TitleField
            id={`block-${id}-title`}
            noun={noun}
            value={title}
            invalid={at('title').length > 0}
            onChange={onTitleChange}
          />
        )}
        <Button
          ref={shutRef}
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Shut ${noun}`}
          title={`Shut ${noun}`}
          onClick={() => toggle(false)}>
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
          ariaLabel={noun === 'block' ? 'Block text' : 'Text'}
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
      <div className="flex items-center gap-[12px] text-[12px] text-hint tabular-nums max-sm:text-[13px]">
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
        {actions !== undefined ? (
          <span className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-[4px]">
            {actions}
          </span>
        ) : empty ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={REMOVE_CLASS}
            onClick={onRemove}>
            {remove}
          </Button>
        ) : (
          <ConfirmActionButton
            variant="ghost"
            className={REMOVE_CLASS}
            question={`${removeLabel} “${name}”?`}
            description="Its text goes with it. This cannot be undone."
            confirmLabel={removeLabel}
            busyLabel="Deleting…"
            onConfirm={onRemove}>
            {remove}
          </ConfirmActionButton>
        )}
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

/** The blocks as one list of rows, and a line when there are none. */
export function InstructionBlockList({
  empty,
  emptyLabel,
  children,
}: {
  empty: boolean;
  emptyLabel: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div data-slot="instructions-card" className="flex flex-col gap-[8px]">
      {empty ? (
        <p className="m-0 text-[12.5px] wrap-anywhere text-muted-foreground max-sm:text-[15px] max-sm:leading-[1.45]">
          {emptyLabel}
        </p>
      ) : (
        <SettingsList className="overflow-hidden shadow-panel-sm">
          {children}
        </SettingsList>
      )}
    </div>
  );
}
