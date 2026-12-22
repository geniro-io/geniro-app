// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  click,
  dayCell,
  focused,
  mount,
  openPicker as open,
  pickerPanel as panel,
  press,
  trigger,
  unmountAll,
} from '../../__tests__/picker-dom';
import type * as narrowViewport from '../use-narrow-viewport';
import { DateField } from './date-field';

const narrow = vi.hoisted(() => ({ phone: false }));
vi.mock('../use-narrow-viewport', async (importOriginal) => ({
  ...(await importOriginal<typeof narrowViewport>()),
  useNarrowViewport: () => narrow.phone,
}));

afterEach(() => {
  unmountAll();
  narrow.phone = false;
});

const SHORT = { day: 'numeric', month: 'short', year: 'numeric' } as const;
const LONG = {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
} as const;
const MONTH = { month: 'long', year: 'numeric' } as const;

const day = (year: number, month: number, date: number): Date =>
  new Date(year, month - 1, date);
const longLabel = (date: Date): string =>
  date.toLocaleDateString(undefined, LONG);
const monthTitle = (date: Date): string =>
  date.toLocaleDateString(undefined, MONTH);

const gridTitle = (): string | null =>
  document.querySelector('[role="grid"]')?.getAttribute('aria-label') ?? null;

const navigate = (label: 'Next month' | 'Previous month'): void => {
  click(document.querySelector(`[aria-label="${label}"]`)!);
};

const monthButton = (
  label: 'Next month' | 'Previous month',
): HTMLButtonElement =>
  document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

function field(over: {
  value: string;
  min?: string;
  max?: string;
  disabled?: boolean;
}): {
  el: HTMLDivElement;
  onChange: ReturnType<typeof vi.fn>;
} {
  const onChange = vi.fn();
  const el = mount(
    <DateField
      value={over.value}
      min={over.min}
      max={over.max}
      disabled={over.disabled}
      onChange={onChange}
      aria-label="Date"
    />,
  );
  return { el, onChange };
}

describe('DateField', () => {
  it('shows the chosen day in the locale, read as a local day', () => {
    const { el } = field({ value: '2026-03-01' });

    expect(trigger(el).textContent).toBe(
      day(2026, 3, 1).toLocaleDateString(undefined, SHORT),
    );
  });

  it('opens on the chosen month with the chosen day selected', () => {
    const { el } = field({ value: '2026-03-01' });
    open(el);

    expect(gridTitle()).toBe(monthTitle(day(2026, 3, 1)));
    expect(
      dayCell(day(2026, 3, 1)).parentElement?.getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('commits the picked day as YYYY-MM-DD and closes', () => {
    const { el, onChange } = field({ value: '2026-03-01' });
    open(el);

    click(dayCell(day(2026, 3, 15)));

    expect(onChange).toHaveBeenLastCalledWith('2026-03-15');
    expect(panel()).toBeNull();
  });

  it('does not pick a day before min', () => {
    const { el, onChange } = field({ value: '2026-03-12', min: '2026-03-10' });
    open(el);

    expect(dayCell(day(2026, 3, 9)).getAttribute('aria-disabled')).toBe('true');
    click(dayCell(day(2026, 3, 9)));

    expect(onChange).not.toHaveBeenCalled();
    expect(panel()).not.toBeNull();

    click(dayCell(day(2026, 3, 10)));
    expect(onChange).toHaveBeenLastCalledWith('2026-03-10');
  });

  it('does not pick a day after max', () => {
    const { el, onChange } = field({ value: '2026-03-12', max: '2026-03-20' });
    open(el);

    expect(dayCell(day(2026, 3, 21)).getAttribute('aria-disabled')).toBe(
      'true',
    );
    click(dayCell(day(2026, 3, 21)));

    expect(onChange).not.toHaveBeenCalled();
    expect(panel()).not.toBeNull();

    click(dayCell(day(2026, 3, 20)));
    expect(onChange).toHaveBeenLastCalledWith('2026-03-20');
  });

  it('keeps the keyboard inside min and max', () => {
    const { el } = field({
      value: '2026-03-12',
      min: '2026-03-10',
      max: '2026-03-25',
    });
    open(el);

    press(focused(), 'PageDown');
    expect(focused().getAttribute('aria-label')).toBe(
      longLabel(day(2026, 3, 25)),
    );

    press(focused(), 'PageUp');
    expect(focused().getAttribute('aria-label')).toBe(
      longLabel(day(2026, 3, 10)),
    );
    expect(gridTitle()).toBe(monthTitle(day(2026, 3, 1)));
  });

  it('moves across a month end with ArrowRight and commits on Enter', () => {
    const { el, onChange } = field({ value: '2026-03-31' });
    open(el);

    press(focused(), 'ArrowRight');

    expect(focused().getAttribute('aria-label')).toBe(
      longLabel(day(2026, 4, 1)),
    );
    expect(gridTitle()).toBe(monthTitle(day(2026, 4, 1)));

    press(focused(), 'Enter');

    expect(onChange).toHaveBeenLastCalledWith('2026-04-01');
    expect(panel()).toBeNull();
  });

  it('opens on today, focused, when there is no value', () => {
    const { el } = field({ value: '' });
    open(el);

    const today = new Date();
    expect(focused().getAttribute('aria-label')).toBe(longLabel(today));
    expect(dayCell(today).getAttribute('aria-current')).toBe('date');
  });

  it('closes on Escape without a change', () => {
    const { el, onChange } = field({ value: '2026-03-01' });
    open(el);

    press(focused(), 'Escape');

    expect(panel()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not open while disabled', () => {
    const { el } = field({ value: '2026-03-01', disabled: true });
    open(el);

    expect(panel()).toBeNull();
  });

  it('offers the same calendar in a bottom sheet on a narrow viewport', () => {
    narrow.phone = true;
    const { el, onChange } = field({ value: '2026-03-01' });
    open(el);

    expect(document.querySelector('[data-slot="bottom-sheet"]')).not.toBeNull();

    click(dayCell(day(2026, 3, 7)));

    expect(onChange).toHaveBeenLastCalledWith('2026-03-07');
  });
});
