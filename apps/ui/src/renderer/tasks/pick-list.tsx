import { Check, Plus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { ChipChevron, chipVariants } from '../components/ui/chip';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import {
  BoardPanel,
  PANEL_ROW_CLASS,
  PanelGroup,
  PanelRowIcon,
} from './board-panel';

export interface PickOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  /** The background class of a dot, drawn where there is no icon. */
  dot?: string;
  /** Muted words before the label, such as a task's key. */
  lead?: string;
  /** A second, muted line. */
  note?: string;
  /** How many it holds, muted at the row's end. */
  count?: number;
  disabled?: boolean;
}

export interface PickSection {
  label?: string;
  options: readonly PickOption[];
}

type PickChoice =
  | {
      multiple?: false;
      value: string | null;
      onChange: (value: string) => void;
    }
  | {
      multiple: true;
      value: readonly string[];
      onChange: (values: string[]) => void;
    };

export type PickListProps = PickChoice & {
  /** What is picked: the list's name. */
  label: string;
  /** The words of the search field. */
  placeholder: string;
  sections: readonly PickSection[];
  /** A last row that makes a new value of what was typed. */
  create?: {
    label: (text: string) => string;
    onCreate: (text: string) => void;
    maxLength?: number;
  };
  /** A first row that takes the choice away. */
  clear?: { label: string; onClear: () => void };
  /** What the list says with nothing to offer. */
  empty?: string;
  /** A pick of one is made. */
  onDone?: () => void;
};

type Row =
  | { key: string; kind: 'clear' }
  | { key: string; kind: 'create' }
  | { key: string; kind: 'option'; option: PickOption };

const CLEAR_KEY = 'clear';
const CREATE_KEY = 'create';
const optionKey = (value: string): string => `option:${value}`;

/**
 * A search field over a list of rows: the arrows move, Enter picks, Escape
 * empties the field first. One pick ends it; with `multiple` it stays open and
 * a second press takes the pick back.
 */
export function PickList(props: PickListProps): React.JSX.Element {
  const {
    label,
    placeholder,
    sections,
    create,
    clear,
    empty = 'No matches',
    onDone,
  } = props;
  const [query, setQuery] = useState('');
  const [held, setHeld] = useState<string | null>(null);
  const phone = useNarrowViewport();
  const input = useRef<HTMLInputElement | null>(null);
  const nodes = useRef(new Map<string, HTMLButtonElement>());
  const listId = useId();
  const chosen: readonly string[] = props.multiple
    ? props.value
    : props.value === null
      ? []
      : [props.value];

  const text = query.trim();
  const needle = text.toLowerCase();
  const shown = sections
    .map((section) => ({
      ...section,
      options: section.options.filter(
        (option) =>
          needle === '' ||
          option.label.toLowerCase().includes(needle) ||
          (option.lead?.toLowerCase().includes(needle) ?? false),
      ),
    }))
    .filter((section) => section.options.length > 0);
  const offersCreate =
    create !== undefined &&
    text !== '' &&
    !sections.some((section) =>
      section.options.some((option) => option.label === text),
    );
  const rows: Row[] = [
    ...(clear === undefined
      ? []
      : [{ key: CLEAR_KEY, kind: 'clear' as const }]),
    ...shown.flatMap((section) =>
      section.options.map((option) => ({
        key: optionKey(option.value),
        kind: 'option' as const,
        option,
      })),
    ),
    ...(offersCreate ? [{ key: CREATE_KEY, kind: 'create' as const }] : []),
  ];
  const open = rows.filter(
    (row) => row.kind !== 'option' || row.option.disabled !== true,
  );
  const options = open.filter((row) => row.kind === 'option');
  const first =
    (needle === '' && !props.multiple
      ? options.find((row) => chosen.includes(row.option.value))
      : undefined) ??
    options[0] ??
    open.find((row) => row.kind === 'create') ??
    open[0];
  const active = (open.find((row) => row.key === held) ?? first)?.key ?? null;
  const idOf = (key: string): string => `${listId}-${key}`;

  useEffect(() => {
    // A phone raises its keyboard only when the field is tapped.
    if (!phone) {
      input.current?.focus({ preventScroll: true });
    }
  }, [phone]);

  useEffect(() => {
    if (active !== null) {
      nodes.current.get(active)?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [active]);

  const search = (next: string): void => {
    setQuery(next);
    setHeld(null);
  };

  const press = (row: Row): void => {
    if (row.kind === 'clear') {
      clear?.onClear();
    } else if (row.kind === 'create') {
      create?.onCreate(text);
    } else if (props.multiple) {
      const { value } = row.option;
      props.onChange(
        chosen.includes(value)
          ? chosen.filter((entry) => entry !== value)
          : [...chosen, value],
      );
    } else if (row.option.value !== props.value) {
      props.onChange(row.option.value);
    }
    if (!props.multiple) {
      onDone?.();
      return;
    }
    setQuery('');
    // The highlight stays on what was just toggled or made.
    setHeld(row.kind === 'create' ? optionKey(text) : row.key);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const at = open.findIndex((row) => row.key === active);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = open[(at + step + open.length) % open.length];
      if (next === undefined) {
        return;
      }
      setHeld(next.key);
      if (event.target !== input.current) {
        nodes.current.get(next.key)?.focus();
      }
    } else if (event.key === 'Enter' && event.target === input.current) {
      event.preventDefault();
      const row = open.find((entry) => entry.key === active);
      if (row !== undefined) {
        press(row);
      }
    } else if (event.key === 'Escape' && query !== '') {
      event.preventDefault();
      event.stopPropagation();
      search('');
    }
  };

  const rowProps = (row: Row) => ({
    id: idOf(row.key),
    type: 'button' as const,
    role: 'option',
    ref: (node: HTMLButtonElement | null): void => {
      if (node === null) {
        nodes.current.delete(row.key);
      } else {
        nodes.current.set(row.key, node);
      }
    },
    onMouseMove: () => setHeld(row.key),
    onFocus: () => setHeld(row.key),
    onClick: () => press(row),
    className: cn(
      PANEL_ROW_CLASS,
      'shrink-0 cursor-pointer focus-outline-inset disabled:cursor-not-allowed disabled:opacity-45',
      // A phone has no arrows: a row lit before anything is typed reads as chosen.
      row.key === active && (!phone || needle !== '') && 'bg-accent',
    ),
  });

  return (
    <div
      data-slot="pick-list"
      onKeyDown={onKeyDown}
      className="flex min-w-0 flex-col">
      <div className="border-b border-border px-[13px] py-[5px] max-sm:sticky max-sm:top-0 max-sm:z-10 max-sm:bg-card max-sm:px-[12px] max-sm:py-0">
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={active === null ? undefined : idOf(active)}
          aria-label={placeholder}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          maxLength={create?.maxLength}
          value={query}
          onChange={(event) => search(event.target.value)}
          className="w-full bg-transparent py-[5px] text-[13px] text-foreground outline-none placeholder:text-hint max-sm:min-h-touch max-sm:text-[16px]"
        />
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={label}
        aria-multiselectable={props.multiple || undefined}
        className="flex max-h-[320px] flex-col overflow-y-auto p-[4px] max-sm:max-h-none max-sm:overflow-visible max-sm:px-0 max-sm:pb-0">
        {rows
          .filter((row) => row.kind === 'clear')
          .map((row) => (
            <button key={row.key} {...rowProps(row)} aria-selected={false}>
              <PanelRowIcon>
                <X />
              </PanelRowIcon>
              <span className="min-w-0 flex-1 wrap-anywhere">
                {clear?.label}
              </span>
            </button>
          ))}
        {shown.map((section) => (
          <PanelGroup key={section.label ?? ''} label={section.label}>
            {section.options.map((option) => {
              const row: Row = {
                key: optionKey(option.value),
                kind: 'option',
                option,
              };
              const selected = chosen.includes(option.value);
              return (
                <button
                  key={option.value}
                  {...rowProps(row)}
                  aria-selected={selected}
                  disabled={option.disabled}>
                  {option.icon === undefined &&
                  option.dot === undefined ? null : (
                    <PanelRowIcon>
                      {option.icon ?? (
                        <span
                          className={cn('size-[9px] rounded-full', option.dot)}
                        />
                      )}
                    </PanelRowIcon>
                  )}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex min-w-0 items-baseline gap-[7px]">
                      {option.lead === undefined ? null : (
                        <span className="shrink-0 font-mono text-[12px] text-muted-foreground max-sm:text-[13px]">
                          {option.lead}
                        </span>
                      )}
                      <span
                        title={
                          option.lead === undefined ? undefined : option.label
                        }
                        className={cn(
                          'min-w-0',
                          option.lead === undefined
                            ? 'wrap-anywhere'
                            : 'truncate',
                        )}>
                        {option.label}
                      </span>
                    </span>
                    {option.note === undefined ? null : (
                      <span className="text-[12px]/[16px] text-hint max-sm:text-[13px]/[18px]">
                        {option.note}
                      </span>
                    )}
                  </span>
                  {option.count === undefined ? null : (
                    <span className="shrink-0 text-hint tabular-nums">
                      {option.count}
                    </span>
                  )}
                  {selected ? (
                    <Check
                      className="size-[14px] shrink-0 text-muted-foreground max-sm:size-[16px]"
                      aria-hidden
                    />
                  ) : null}
                </button>
              );
            })}
          </PanelGroup>
        ))}
        {rows
          .filter((row) => row.kind === 'create')
          .map((row) => (
            <button key={row.key} {...rowProps(row)} aria-selected={false}>
              <PanelRowIcon>
                <Plus />
              </PanelRowIcon>
              <span className="min-w-0 flex-1 wrap-anywhere">
                {create?.label(text)}
              </span>
            </button>
          ))}
        {shown.length === 0 && !offersCreate ? (
          <p className="px-[9px] py-[8px] text-[13px] text-muted-foreground max-sm:px-[12px] max-sm:text-[15px]">
            {empty}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export interface PickTriggerProps {
  type: 'button';
  role: 'combobox';
  'data-menu-trigger': true;
  'aria-label': string;
  'aria-haspopup': 'dialog';
  'aria-expanded': boolean;
  disabled: boolean;
  onClick: () => void;
}

/** Draws the closed control; `anchor` is the element the list hangs from. */
export type PickTrigger = (
  props: PickTriggerProps,
  anchor: (node: HTMLElement | null) => void,
) => React.ReactNode;

/** The closed control of a picker, given its value's glyph and words. */
export type PickFace = (
  icon: React.ReactNode,
  words: React.ReactNode,
) => PickTrigger;

/** The value as a chip with a chevron. */
export const chipFace =
  (className?: string): PickFace =>
  (icon, words) =>
  (props, anchor) => (
    <button
      {...props}
      ref={anchor}
      className={cn(
        chipVariants({ interactive: true, tone: 'active' }),
        'max-w-full min-w-0',
        className,
      )}>
      <span className="flex min-w-0 items-center gap-[6px]">
        {icon}
        <span className="min-w-0 truncate">{words}</span>
      </span>
      <ChipChevron />
    </button>
  );

/** {@link PickList} behind a control of the caller's: at it on a Mac, a bottom sheet on a phone. */
export function PickMenu({
  renderTrigger,
  disabled = false,
  align = 'start',
  ...list
}: PickListProps & {
  renderTrigger: PickTrigger;
  disabled?: boolean;
  align?: 'start' | 'end';
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLElement | null>(null);
  return (
    <>
      {renderTrigger(
        {
          type: 'button',
          role: 'combobox',
          'data-menu-trigger': true,
          'aria-label': list.label,
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          disabled,
          onClick: () => setOpen((current) => !current),
        },
        (node) => {
          anchorRef.current = node;
        },
      )}
      <BoardPanel
        open={open && !disabled}
        onClose={() => setOpen(false)}
        triggerRef={anchorRef}
        label={list.label}
        align={align}
        done={list.multiple === true}
        className="w-[260px]">
        <PickList {...list} onDone={() => setOpen(false)} />
      </BoardPanel>
    </>
  );
}
