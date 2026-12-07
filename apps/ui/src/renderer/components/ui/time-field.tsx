import { Clock } from 'lucide-react';
import * as React from 'react';

import { useNarrowViewport } from '../use-narrow-viewport';
import { BottomSheet } from './bottom-sheet';
import { FIELD_SURFACE } from './input';
import { Popover } from './popover';
import { cn } from './utils';

type Column = 'hour' | 'minute';

const COLUMNS: readonly Column[] = ['hour', 'minute'];

const LABEL: Record<Column, string> = { hour: 'Hours', minute: 'Minutes' };

const VALUES: Record<Column, readonly string[]> = {
  hour: twoDigits(24),
  minute: twoDigits(60),
};

const PLACEHOLDER = '--:--';

const OPTION_CLASS =
  'flex h-[32px] w-full cursor-pointer items-center justify-center rounded-lg text-[13px] tabular-nums text-foreground transition-colors duration-fast ease-standard is-hover:bg-accent focus-outline max-sm:h-[40px] max-sm:text-[15px]';

const SELECTED_CLASS = 'bg-accent font-medium text-accent-foreground';

function twoDigits(count: number): string[] {
  return Array.from({ length: count }, (_, index) =>
    String(index).padStart(2, '0'),
  );
}

/** The two parts of an "HH:MM" value; a part is null while the value is empty. */
function partsOf(value: string): Record<Column, string | null> {
  const [hour = null, minute = null] = value === '' ? [] : value.split(':');
  return { hour, minute };
}

function optionAt(
  list: HTMLElement | null | undefined,
  index: number,
): HTMLElement | null {
  const node = list?.children.item(index);
  return node instanceof HTMLElement ? node : null;
}

/**
 * The one way to pick a time of day: an "HH:MM" field that opens an hour and a
 * minute column. A popover on a desktop, the same columns in a bottom sheet on
 * a phone. Picking an hour keeps the panel open; picking a minute closes it.
 */
export function TimeField({
  value,
  onChange,
  'aria-label': ariaLabel,
  id,
  disabled = false,
  className,
}: {
  /** "HH:MM" on a 24-hour clock, or '' for none. */
  value: string;
  onChange: (next: string) => void;
  'aria-label': string;
  id?: string;
  disabled?: boolean;
  className?: string;
}): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const phone = useNarrowViewport();
  const selected = partsOf(value);
  const shown = open && !disabled;

  const close = (): void => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const pick = (column: Column, part: string): void => {
    if (column === 'hour') {
      onChange(`${part}:${selected.minute ?? '00'}`);
      return;
    }
    onChange(`${selected.hour ?? '00'}:${part}`);
    close();
  };

  const columns = <TimeColumns selected={selected} onPick={pick} />;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        data-slot="time-field"
        data-menu-trigger
        aria-haspopup="dialog"
        aria-expanded={shown}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          setOpen((current) => !current);
        }}
        className={cn(
          FIELD_SURFACE,
          'inline-flex h-field w-auto shrink-0 cursor-pointer items-center gap-[6px] rounded-lg px-[10px] is-hover:bg-accent aria-expanded:shadow-[inset_0_0_0_1.5px_var(--hint)] max-sm:h-[34px]',
          className,
        )}>
        <Clock aria-hidden="true" className="size-[14px] shrink-0 text-hint" />
        <span className={cn('tabular-nums', value === '' && 'text-hint')}>
          {value === '' ? PLACEHOLDER : value}
        </span>
      </button>
      {phone ? (
        <BottomSheet open={shown} onClose={close} title={ariaLabel}>
          {columns}
        </BottomSheet>
      ) : (
        <Popover
          open={shown}
          onClose={close}
          triggerRef={triggerRef}
          anchor="viewport"
          side="bottom"
          align="start"
          label={ariaLabel}>
          {columns}
        </Popover>
      )}
    </>
  );
}

/**
 * The two listboxes. Each column keeps one tabbable option (the roving
 * tabindex); arrows move within a column and switch between them, Enter and
 * Space commit the focused option, and the selected value is centred on open.
 */
function TimeColumns({
  selected,
  onPick,
}: {
  selected: Record<Column, string | null>;
  onPick: (column: Column, part: string) => void;
}): React.JSX.Element {
  const [start] = React.useState<Record<Column, number>>(() => ({
    hour: Math.max(0, VALUES.hour.indexOf(selected.hour ?? '00')),
    minute: Math.max(0, VALUES.minute.indexOf(selected.minute ?? '00')),
  }));
  const [active, setActive] = React.useState(start);
  const lists = React.useRef<Record<Column, HTMLDivElement | null>>({
    hour: null,
    minute: null,
  });

  React.useEffect(() => {
    for (const column of COLUMNS) {
      const list = lists.current[column];
      const option = optionAt(list, start[column]);
      if (list && option) {
        list.scrollTop =
          option.offsetTop - (list.clientHeight - option.offsetHeight) / 2;
      }
    }
    optionAt(lists.current.hour, start.hour)?.focus();
  }, [start]);

  const move = (column: Column, index: number): void => {
    const next = Math.min(VALUES[column].length - 1, Math.max(0, index));
    setActive((current) => ({ ...current, [column]: next }));
    optionAt(lists.current[column], next)?.focus();
  };

  const handleKey = (
    event: React.KeyboardEvent<HTMLDivElement>,
    column: Column,
  ): void => {
    const index = active[column];
    const other: Column = column === 'hour' ? 'minute' : 'hour';
    switch (event.key) {
      case 'ArrowUp':
        move(column, index - 1);
        break;
      case 'ArrowDown':
        move(column, index + 1);
        break;
      case 'Home':
        move(column, 0);
        break;
      case 'End':
        move(column, VALUES[column].length - 1);
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
        move(other, active[other]);
        break;
      case 'Enter':
      case ' ': {
        const part = VALUES[column][index];
        if (part !== undefined) {
          onPick(column, part);
        }
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <div className="flex justify-center gap-[6px] p-[6px]">
      {COLUMNS.map((column) => (
        <div
          key={column}
          ref={(node) => {
            lists.current[column] = node;
          }}
          role="listbox"
          aria-label={LABEL[column]}
          onKeyDown={(event) => {
            handleKey(event, column);
          }}
          className="relative flex h-[224px] w-[64px] flex-col overflow-y-auto max-sm:h-[280px]">
          {VALUES[column].map((part, index) => (
            <div
              key={part}
              role="option"
              aria-selected={selected[column] === part}
              tabIndex={active[column] === index ? 0 : -1}
              onClick={() => {
                onPick(column, part);
              }}
              onFocus={() => {
                setActive((current) => ({ ...current, [column]: index }));
              }}
              className={cn(
                OPTION_CLASS,
                selected[column] === part && SELECTED_CLASS,
              )}>
              {part}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
