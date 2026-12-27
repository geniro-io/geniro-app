import { Clock } from 'lucide-react';
import * as React from 'react';

import { clockHour, clockWord } from '../../clock';
import {
  PICKER_CELL_CLASS,
  PICKER_SELECTED_CLASS,
  PickerField,
} from './picker-field';
import { cn } from './utils';

type Column = 'hour' | 'minute';

const COLUMNS: readonly Column[] = ['hour', 'minute'];

const LABEL: Record<Column, string> = { hour: 'Hours', minute: 'Minutes' };

const VALUES: Record<Column, readonly string[]> = {
  hour: twoDigits(24),
  minute: twoDigits(60),
};

const PLACEHOLDER = '--:--';

/**
 * Both columns show seven rows (five on a phone): an odd count, so one row
 * sits in the middle, with half the window's rows of padding above and below.
 * Any value, 00 and 23 or 59 included, can then be centred, and the snap leaves
 * whole rows at both edges.
 */
const COLUMN_CLASS =
  'relative flex h-[calc(var(--menu-item-height)*7)] w-[64px] flex-col overflow-y-auto py-[calc(var(--menu-item-height)*3)] snap-y snap-mandatory [scrollbar-width:none] max-sm:h-[220px] max-sm:py-[88px]';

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

/** Scrolls a column so the option sits in its middle row. */
function centre(list: HTMLElement, option: HTMLElement): void {
  list.scrollTop =
    option.offsetTop + option.offsetHeight / 2 - list.clientHeight / 2;
}

/**
 * The one way to pick a time of day: an "HH:MM" field that opens an hour and a
 * minute column. A popover on a desktop, the same columns in a bottom sheet on
 * a phone. Picking an hour keeps the panel open; picking a minute closes it.
 * It reads in the Mac's clock, 12 or 24 hours; its value never does.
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
  const selected = partsOf(value);

  return (
    <PickerField
      slot="time-field"
      id={id}
      label={ariaLabel}
      icon={Clock}
      text={value === '' ? PLACEHOLDER : clockWord(value)}
      placeholder={value === ''}
      disabled={disabled}
      className={className}
      panel={(close) => (
        <TimeColumns
          selected={selected}
          onPick={(column, part) => {
            if (column === 'hour') {
              onChange(`${part}:${selected.minute ?? '00'}`);
              return;
            }
            onChange(`${selected.hour ?? '00'}:${part}`);
            close();
          }}
        />
      )}
    />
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
        centre(list, option);
      }
    }
    optionAt(lists.current.hour, start.hour)?.focus({ preventScroll: true });
  }, [start]);

  const move = (column: Column, index: number): void => {
    const next = Math.min(VALUES[column].length - 1, Math.max(0, index));
    setActive((current) => ({ ...current, [column]: next }));
    const list = lists.current[column];
    const option = optionAt(list, next);
    if (list && option) {
      centre(list, option);
      option.focus({ preventScroll: true });
    }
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
      {COLUMNS.map((column, columnIndex) => (
        <React.Fragment key={column}>
          {columnIndex === 0 ? null : (
            <div aria-hidden="true" className="w-px shrink-0 bg-border" />
          )}
          <div className="flex flex-col items-stretch">
            <div
              aria-hidden="true"
              className="pb-[4px] text-center text-[11px] text-hint">
              {LABEL[column]}
            </div>
            <div
              ref={(node) => {
                lists.current[column] = node;
              }}
              role="listbox"
              aria-label={LABEL[column]}
              onKeyDown={(event) => {
                handleKey(event, column);
              }}
              className={COLUMN_CLASS}>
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
                    PICKER_CELL_CLASS,
                    'snap-center',
                    selected[column] === part && PICKER_SELECTED_CLASS,
                  )}>
                  {column === 'hour' ? clockHour(Number(part)) : part}
                </div>
              ))}
            </div>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}
