// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  click,
  dayCell,
  focused,
  mount,
  pickerPanel as panel,
  press,
  unmountAll,
} from '../../__tests__/picker-dom';
import type * as narrowViewport from '../use-narrow-viewport';
import { DateField } from './date-field';
import { TimeField } from './time-field';

const narrow = vi.hoisted(() => ({ phone: false }));
vi.mock('../use-narrow-viewport', async (importOriginal) => ({
  ...(await importOriginal<typeof narrowViewport>()),
  useNarrowViewport: () => narrow.phone,
}));

afterEach(() => {
  unmountAll();
  narrow.phone = false;
  vi.useRealTimers();
});

const triggerNamed = (name: string): HTMLButtonElement =>
  document.querySelector<HTMLButtonElement>(
    `[data-menu-trigger][aria-label="${name}"]`,
  )!;

/** A date and a time field inside one `<label>`, as a card's date-time field draws them. */
function labelledPair(): {
  onDate: ReturnType<typeof vi.fn>;
  onTime: ReturnType<typeof vi.fn>;
} {
  const onDate = vi.fn();
  const onTime = vi.fn();
  mount(
    <label>
      <span>Meeting</span>
      <DateField value="2026-03-10" onChange={onDate} aria-label="Meeting" />
      <TimeField value="09:30" onChange={onTime} aria-label="Meeting time" />
    </label>,
  );
  return { onDate, onTime };
}

describe('PickerField inside a label', () => {
  it('keeps the time panel open, and the date panel shut, after a press in its columns', () => {
    const { onDate } = labelledPair();

    click(triggerNamed('Meeting time'));
    click(document.querySelector('[role="listbox"][aria-label="Hours"]')!);

    expect(onDate).not.toHaveBeenCalled();
    expect(panel()?.getAttribute('aria-label')).toBe('Meeting time');
    expect(triggerNamed('Meeting').getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the calendar open after a press on its month title', () => {
    labelledPair();

    click(triggerNamed('Meeting'));
    click(
      document
        .querySelector('[role="grid"]')!
        .previousElementSibling!.querySelector('span')!,
    );

    expect(panel()?.getAttribute('aria-label')).toBe('Meeting');
    expect(triggerNamed('Meeting').getAttribute('aria-expanded')).toBe('true');
  });

  it('commits a picked day once and closes', () => {
    const { onDate } = labelledPair();

    click(triggerNamed('Meeting'));
    click(dayCell(new Date(2026, 2, 12)));

    expect(onDate).toHaveBeenCalledTimes(1);
    expect(onDate).toHaveBeenLastCalledWith('2026-03-12');
    expect(panel()).toBeNull();
  });
});

describe('PickerField keyboard', () => {
  it('keeps Tab inside the open calendar', () => {
    mount(
      <DateField value="2026-03-10" onChange={vi.fn()} aria-label="Date" />,
    );
    click(triggerNamed('Date'));
    const day = focused();
    expect(day.getAttribute('data-slot')).toBe('date-field-day');

    press(day, 'Tab');

    expect(panel()).not.toBeNull();
    expect(focused().getAttribute('aria-label')).toBe('Previous month');
  });

  it('takes Shift+Tab from the first stop round to the last', () => {
    mount(
      <DateField value="2026-03-10" onChange={vi.fn()} aria-label="Date" />,
    );
    click(triggerNamed('Date'));
    const previous = document.querySelector<HTMLElement>(
      '[aria-label="Previous month"]',
    )!;
    previous.focus();

    focused().dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(focused().getAttribute('data-slot')).toBe('date-field-day');
  });

  it('keeps Tab inside the open time columns', () => {
    mount(<TimeField value="09:30" onChange={vi.fn()} aria-label="Time" />);
    click(triggerNamed('Time'));
    const minute = document.querySelector<HTMLElement>(
      '[role="listbox"][aria-label="Minutes"] [tabindex="0"]',
    )!;
    minute.focus();

    press(minute, 'Tab');

    expect(panel()).not.toBeNull();
    expect(focused().closest('[aria-label="Hours"]')).not.toBeNull();
  });
});
