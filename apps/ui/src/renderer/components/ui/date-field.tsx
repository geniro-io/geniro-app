import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';

import { Button } from './button';
import {
  PICKER_CELL_CLASS,
  PICKER_SELECTED_CLASS,
  PickerField,
} from './picker-field';
import { cn } from './utils';

const PLACEHOLDER = 'Pick a date';

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

const SHORT_DAY: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
};

const LONG_DAY: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
};

const MONTH: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' };

/** January 2024 starts on a Monday, so these are the week's days, Monday first. */
const WEEKDAYS = Array.from(
  { length: 7 },
  (_, index) => new Date(2024, 0, 1 + index),
);

/** A "YYYY-MM-DD" value as a local day: `new Date(text)` reads it as UTC, one day early west of Greenwich. */
function parseDay(value: string): Date | null {
  const match = DAY_KEY.exec(value);
  if (match === null) {
    return null;
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Whether a "YYYY-MM-DD" day lies outside the range a field allows. */
function outOfRange(
  key: string,
  min: string,
  max: string | undefined,
): boolean {
  return key < min || (max !== undefined && key > max);
}

function dayKey(day: Date): string {
  const month = String(day.getMonth() + 1).padStart(2, '0');
  const date = String(day.getDate()).padStart(2, '0');
  return `${day.getFullYear()}-${month}-${date}`;
}

function addDays(day: Date, count: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + count);
}

/** Keeps the day of the month, clamped to the shorter month. */
function addMonths(day: Date, count: number): Date {
  const first = new Date(day.getFullYear(), day.getMonth() + count, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(
    first.getFullYear(),
    first.getMonth(),
    Math.min(day.getDate(), last),
  );
}

/** The Monday of the week the day falls in. */
function weekStart(day: Date): Date {
  return addDays(day, -((day.getDay() + 6) % 7));
}

/** The six weeks a month's grid shows, so the panel keeps one height from month to month. */
function weeksOf(active: Date): Date[][] {
  const start = weekStart(new Date(active.getFullYear(), active.getMonth(), 1));
  return Array.from({ length: 6 }, (_, row) =>
    Array.from({ length: 7 }, (_, column) => addDays(start, row * 7 + column)),
  );
}

/** Where a key moves the active day; null for a key that does not move it. */
function stepFrom(key: string, day: Date): Date | null {
  switch (key) {
    case 'ArrowLeft':
      return addDays(day, -1);
    case 'ArrowRight':
      return addDays(day, 1);
    case 'ArrowUp':
      return addDays(day, -7);
    case 'ArrowDown':
      return addDays(day, 7);
    case 'PageUp':
      return addMonths(day, -1);
    case 'PageDown':
      return addMonths(day, 1);
    case 'Home':
      return weekStart(day);
    case 'End':
      return addDays(weekStart(day), 6);
    default:
      return null;
  }
}

/** Moves focus to the one day the grid keeps tabbable. */
function focusActive(grid: HTMLElement | null): void {
  grid?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
}

/**
 * A calendar day, picked from a month grid. The value is a "YYYY-MM-DD" day,
 * drawn in the same field and panel as the time field beside it: a popover on
 * a desktop, a bottom sheet on a phone. Picking a day commits it and closes.
 */
export function DateField({
  value,
  onChange,
  'aria-label': ariaLabel,
  id,
  disabled = false,
  className,
  min,
  max,
  describe,
  placeholder = PLACEHOLDER,
}: {
  /** "YYYY-MM-DD", or '' for none. */
  value: string;
  onChange: (next: string) => void;
  'aria-label': string;
  id?: string;
  disabled?: boolean;
  className?: string;
  /** "YYYY-MM-DD": the days before it cannot be picked. */
  min?: string;
  /** "YYYY-MM-DD": the days after it cannot be picked. */
  max?: string;
  /** The field's own words for a day ("Today"), and whether it is past due; absent shows the short date. */
  describe?: (day: string) => { label: string; alert: boolean } | null;
  /** What the field reads with no day picked. */
  placeholder?: string;
}): React.JSX.Element {
  const chosen = parseDay(value);
  const described = chosen === null ? null : (describe?.(value) ?? null);

  return (
    <PickerField
      slot="date-field"
      id={id}
      label={ariaLabel}
      icon={CalendarDays}
      text={
        chosen === null
          ? placeholder
          : (described?.label ??
            chosen.toLocaleDateString(undefined, SHORT_DAY))
      }
      placeholder={chosen === null}
      alert={described?.alert ?? false}
      disabled={disabled}
      className={className}
      panel={(close) => (
        <DayGrid
          chosen={chosen}
          min={min ?? ''}
          max={max}
          onPick={(day) => {
            onChange(dayKey(day));
            close();
          }}
        />
      )}
    />
  );
}

/**
 * The month grid. It opens on the chosen day's month, or today's, with that day
 * focused. The grid keeps one tabbable day: arrows move by day and week,
 * PageUp and PageDown by month, Home and End to the week's ends, and the
 * active day's month is the one shown.
 */
function DayGrid({
  chosen,
  min,
  max,
  onPick,
}: {
  chosen: Date | null;
  min: string;
  max: string | undefined;
  onPick: (day: Date) => void;
}): React.JSX.Element {
  const [active, setActive] = React.useState<Date>(
    () => chosen ?? addDays(new Date(), 0),
  );
  const grid = React.useRef<HTMLDivElement | null>(null);
  const moved = React.useRef(false);

  const activeKey = dayKey(active);
  const chosenKey = chosen === null ? null : dayKey(chosen);
  const todayKey = dayKey(new Date());
  const title = active.toLocaleDateString(undefined, MONTH);
  const weeks = weeksOf(active);

  React.useEffect(() => {
    focusActive(grid.current);
  }, []);

  React.useEffect(() => {
    if (moved.current) {
      moved.current = false;
      focusActive(grid.current);
    }
  }, [activeKey]);

  const pick = (day: Date): void => {
    if (!outOfRange(dayKey(day), min, max)) {
      onPick(day);
    }
  };

  const handleKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      pick(active);
      return;
    }
    const next = stepFrom(event.key, active);
    if (next === null) {
      return;
    }
    event.preventDefault();
    moved.current = true;
    setActive(next);
  };

  return (
    <div className="flex w-[252px] flex-col gap-[4px] p-[8px] max-sm:w-full">
      <div className="flex h-[30px] items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Previous month"
          onClick={() => {
            setActive((current) => addMonths(current, -1));
          }}>
          <ChevronLeft aria-hidden="true" />
        </Button>
        <span className="type-group-title tabular-nums text-foreground">
          {title}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Next month"
          onClick={() => {
            setActive((current) => addMonths(current, 1));
          }}>
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      <div
        ref={grid}
        role="grid"
        aria-label={title}
        onKeyDown={handleKey}
        className="flex flex-col gap-[2px]">
        <div role="row" className="grid grid-cols-7 gap-[2px]">
          {WEEKDAYS.map((day) => (
            <div
              key={day.getDay()}
              role="columnheader"
              aria-label={day.toLocaleDateString(undefined, {
                weekday: 'long',
              })}
              className="type-meta flex h-[24px] items-center justify-center text-hint">
              {day.toLocaleDateString(undefined, { weekday: 'narrow' })}
            </div>
          ))}
        </div>
        {weeks.map((week, row) => (
          <div key={row} role="row" className="grid grid-cols-7 gap-[2px]">
            {week.map((day) => {
              const key = dayKey(day);
              const selected = key === chosenKey;
              const blocked = outOfRange(key, min, max);
              const today = key === todayKey;
              const inMonth = day.getMonth() === active.getMonth();
              return (
                <div
                  key={key}
                  role="gridcell"
                  aria-selected={selected}
                  className="min-w-0">
                  <button
                    type="button"
                    data-slot="date-field-day"
                    tabIndex={key === activeKey ? 0 : -1}
                    aria-label={day.toLocaleDateString(undefined, LONG_DAY)}
                    aria-current={today ? 'date' : undefined}
                    aria-disabled={blocked || undefined}
                    onClick={() => {
                      pick(day);
                    }}
                    onFocus={() => {
                      setActive((current) =>
                        dayKey(current) === key ? current : day,
                      );
                    }}
                    className={cn(
                      PICKER_CELL_CLASS,
                      !inMonth && 'text-hint',
                      selected && PICKER_SELECTED_CLASS,
                      blocked && 'pointer-events-none text-hint opacity-45',
                    )}>
                    {day.getDate()}
                    {today && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-[4px] size-[4px] rounded-full bg-primary"
                      />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
