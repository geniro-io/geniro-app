import { Maximize2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';

import {
  DictatedField,
  DICTATING_TITLE,
  type FieldDictation,
  useDictatingInto,
} from '../dictation/field-dictation';
import { type LiveValue, useLiveValue } from './live-value';
import { MarkdownEditorDialog } from './markdown-editor-dialog';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';

/**
 * When a computed `line-height` cannot be read as a number — jsdom answers
 * `''`, and a real browser can answer `normal` — the field falls back to this
 * multiple of its font size. It only ever decides how tall the BOUNDS are, so
 * a wrong guess costs a line either way and never the text itself.
 */
const FALLBACK_LINE_HEIGHT_RATIO = 1.5;

/**
 * Whether the browser sizes a textarea to its text by itself. Where it does,
 * the field gets only its floor and ceiling and nothing is measured per
 * keystroke; elsewhere the height is measured on a hidden copy of the field.
 */
const SIZES_ITSELF =
  typeof CSS !== 'undefined' &&
  typeof CSS.supports === 'function' &&
  CSS.supports('field-sizing', 'content');

/** What the hidden copy takes from the field, so its text wraps the same way. */
const COPIED_STYLE = [
  'box-sizing',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'letter-spacing',
  'line-height',
  'overflow-wrap',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'padding-top',
  'border-bottom-width',
  'border-left-width',
  'border-right-width',
  'border-top-width',
  'border-style',
  'tab-size',
  'text-indent',
  'text-transform',
  'white-space',
  'word-break',
  'word-spacing',
] as const;

interface FieldBox {
  lineHeight: number;
  /** Padding plus border, top and bottom. */
  chrome: number;
  borders: number;
}

function fieldBox(el: HTMLTextAreaElement): FieldBox {
  const style = window.getComputedStyle(el);
  const px = (raw: string): number => {
    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const fontSize = Number.parseFloat(style.fontSize);
  const parsedLine = Number.parseFloat(style.lineHeight);
  const lineHeight = Number.isFinite(parsedLine)
    ? parsedLine
    : (Number.isFinite(fontSize) ? fontSize : 16) * FALLBACK_LINE_HEIGHT_RATIO;
  const borders = px(style.borderTopWidth) + px(style.borderBottomWidth);
  return {
    lineHeight,
    borders,
    chrome: px(style.paddingTop) + px(style.paddingBottom) + borders,
  };
}

/**
 * How tall the field's text is, read off a hidden copy at the field's width.
 * The field itself is never collapsed to measure it: a field that shrinks for
 * a moment shrinks the scroller around it, which clamps that scroller's
 * position and moves the page under the reader.
 */
function contentHeight(el: HTMLTextAreaElement): number {
  const doc = el.ownerDocument;
  const copy = doc.createElement('textarea');
  const style = window.getComputedStyle(el);
  for (const property of COPIED_STYLE) {
    copy.style.setProperty(property, style.getPropertyValue(property));
  }
  copy.setAttribute('aria-hidden', 'true');
  copy.tabIndex = -1;
  copy.style.position = 'absolute';
  copy.style.top = '0';
  copy.style.left = '-9999px';
  copy.style.visibility = 'hidden';
  copy.style.overflow = 'hidden';
  copy.style.width = `${el.getBoundingClientRect().width}px`;
  copy.style.height = '0px';
  copy.style.minHeight = '0';
  copy.style.maxHeight = 'none';
  copy.value = el.value;
  doc.body.appendChild(copy);
  const height = copy.scrollHeight;
  copy.remove();
  return height;
}

export type ExpandableTextareaProps = {
  id?: string;
  /** False keeps the text in the field itself: no ⤢ and no editor popup. */
  expandable?: boolean;
  invalid?: boolean;
  /** The inline field's accessible name, for a field with no `<label>`. */
  ariaLabel?: string;
  /** Enforced inline by the browser, and by the popup refusing to Save. */
  maxLength?: number;
  autoFocus?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  disabled?: boolean;
  /** The field's element, for a caller that places the caret or focus. */
  fieldRef?: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
  /**
   * A paste this field's owner wants first refusal on — dropping a screenshot
   * into a task description, which writes a markdown reference rather than the
   * file's name.
   *
   * Passed through rather than handled here: WHAT a pasted file becomes is the
   * caller's business (a chat stages it as an attachment, a description writes
   * a path), and this component knows about neither.
   */
  onPaste?: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  /** Names the field in the popup header, e.g. "Role / system prompt". */
  title: string;
  /** The FLOOR — how tall the field is with nothing in it. */
  rows?: number;
  /** The ceiling it grows to before it starts scrolling instead. */
  maxRows?: number;
  /** Takes the whole height of the box it stands in, which draws the frame: `rows` and `maxRows` no longer size it. */
  fill?: boolean;
  placeholder?: string;
  className?: string;
  /** Adds the microphone, to the field and to its editor popup. */
  dictation?: FieldDictation;
  /** Over the box that holds the field and its microphone. */
  boxClassName?: string;
};

/**
 * A `Textarea` with an expand affordance: the corner ⤢ opens the field in the
 * wide markdown editor popup (`MarkdownEditorDialog`), for text too long to
 * edit comfortably in a side panel. Mirrors the sibling Geniro web app's
 * textarea-with-expand widget, minus its RJSF plumbing — here the control
 * owns its own popup state, so it drops straight into a `Field` wherever a
 * plain `Textarea` would go.
 *
 * **It GROWS with its text**, between {@link rows} (the floor, so an empty
 * field still looks like a field) and {@link maxRows} (the ceiling, past which
 * it scrolls and the ⤢ shows it all). Growing changes the field's height only
 * when its text takes another line, never in between.
 *
 * `onChange` receives the new text (not the event) because both editing
 * surfaces produce it: inline typing and a popup Save.
 */
export function ExpandableTextarea({
  id,
  value,
  onChange,
  title,
  rows = 5,
  maxRows = 10,
  fill = false,
  placeholder,
  className,
  onPaste,
  ariaLabel,
  maxLength,
  autoFocus,
  onFocus,
  onBlur,
  onKeyDown,
  disabled,
  fieldRef,
  invalid,
  expandable = true,
  dictation,
  boxClassName,
}: ExpandableTextareaProps): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  // The popup's Save would replace the words still to come.
  const dictating = useDictatingInto(
    dictation === undefined ? [] : [dictation.id],
  );
  const innerRef = useRef<HTMLTextAreaElement | null>(null);
  const field = fieldRef ?? innerRef;

  const fit = useLatestCallback((): void => {
    const el = field.current;
    if (el === null || fill) {
      return;
    }
    const { lineHeight, chrome, borders } = fieldBox(el);
    const floor = rows * lineHeight + chrome;
    const ceiling = Math.max(maxRows, rows) * lineHeight + chrome;
    // A surrounding box may lower the ceiling for a moment through this property.
    el.style.maxHeight = `min(${ceiling}px, var(--field-room, ${ceiling}px))`;
    if (SIZES_ITSELF) {
      el.style.minHeight = `${floor}px`;
      return;
    }
    const height = `${Math.min(Math.max(contentHeight(el) + borders, floor), ceiling)}px`;
    if (el.style.height !== height) {
      el.style.height = height;
    }
  }, [fill, maxRows, rows]);

  // LAYOUT effect, so the reader never sees a frame of the old height. Where
  // the browser sizes the field, only the bounds are set, once.
  useLayoutEffect(fit, [fit, SIZES_ITSELF ? null : value]);

  // A narrower box wraps the same text onto more lines (the panel these fields
  // live in is drag-resizable), and only the measured fallback needs telling.
  useLayoutEffect(() => {
    const el = field.current;
    if (SIZES_ITSELF || el === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    let width = el.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const next = el.getBoundingClientRect().width;
      if (next !== width) {
        width = next;
        fit();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [fit]);

  const draw = (bare: boolean): React.JSX.Element => (
    <div className={cn('relative', fill && 'h-full')}>
      <Textarea
        id={id}
        ref={field}
        value={value}
        rows={rows}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        disabled={disabled}
        maxLength={maxLength}
        autoFocus={autoFocus}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        // pr-9 keeps typed text from running under the expand button.
        className={cn(
          SIZES_ITSELF && !fill && 'field-sizing-content',
          expandable && 'pr-9',
          fill && 'h-full min-h-0 rounded-none',
          className,
          (bare || fill) && 'bg-transparent shadow-none focus:shadow-none',
        )}
        onPaste={onPaste}
        onChange={(event) => onChange(event.target.value)}
      />
      {expandable ? (
        <>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Expand ${title}`}
            title={dictating ? DICTATING_TITLE : 'Open in editor'}
            disabled={dictating}
            className={cn(
              PHONE_TOUCH_REACH_CLASS,
              'absolute top-1 right-1 text-muted-foreground [&_svg]:size-3.5',
            )}
            onClick={() => setExpanded(true)}>
            <Maximize2 />
          </Button>
          <MarkdownEditorDialog
            open={expanded}
            title={title}
            value={value}
            placeholder={placeholder}
            maxLength={maxLength}
            dictationId={
              dictation === undefined ? undefined : `${dictation.id}:editor`
            }
            onCancel={() => setExpanded(false)}
            onSave={(next) => {
              onChange(next);
              setExpanded(false);
            }}
          />
        </>
      ) : null}
    </div>
  );
  const { look } = dictation ?? {};
  return dictation === undefined || look === undefined ? (
    draw(false)
  ) : (
    <DictatedField
      dictation={{ ...dictation, look }}
      value={value}
      onChange={onChange}
      disabled={disabled}
      boxClassName={boxClassName}>
      {draw}
    </DictatedField>
  );
}

/**
 * {@link ExpandableTextarea} whose text lives in a {@link LiveValue} store, so
 * typing redraws this field alone and not the screen that owns the text.
 */
export function LiveExpandableTextarea({
  text,
  onChange,
  ...props
}: Omit<ExpandableTextareaProps, 'value' | 'onChange'> & {
  text: LiveValue<string>;
  onChange?: (next: string) => void;
}): React.JSX.Element {
  // A store holding nothing yet draws as empty, so the field stays controlled.
  const value = useLiveValue(text) ?? '';
  return (
    <ExpandableTextarea
      {...props}
      value={value}
      onChange={(next) => {
        text.set(next);
        onChange?.(next);
      }}
    />
  );
}
