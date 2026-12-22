// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  click,
  focused,
  mount,
  openPicker as open,
  pickerPanel as panel,
  press,
  trigger,
  unmountAll,
} from '../../__tests__/picker-dom';
import type * as narrowViewport from '../use-narrow-viewport';
import { TimeField } from './time-field';

const narrow = vi.hoisted(() => ({ phone: false }));
vi.mock('../use-narrow-viewport', async (importOriginal) => ({
  ...(await importOriginal<typeof narrowViewport>()),
  useNarrowViewport: () => narrow.phone,
}));

afterEach(() => {
  unmountAll();
  narrow.phone = false;
});

function field(over: { value: string; disabled?: boolean }): {
  el: HTMLDivElement;
  onChange: ReturnType<typeof vi.fn>;
} {
  const onChange = vi.fn();
  const el = mount(
    <TimeField
      value={over.value}
      disabled={over.disabled}
      onChange={onChange}
      aria-label="Time"
    />,
  );
  return { el, onChange };
}

type Column = 'Hours' | 'Minutes';

const column = (name: Column): HTMLElement =>
  document.querySelector<HTMLElement>(
    `[role="listbox"][aria-label="${name}"]`,
  )!;

const options = (name: Column): HTMLElement[] => [
  ...column(name).querySelectorAll<HTMLElement>('[role="option"]'),
];

const pick = (name: Column, text: string): void => {
  click(options(name).find((item) => item.textContent === text)!);
};

describe('TimeField', () => {
  it('commits an hour with the current minute and keeps the panel open', () => {
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    pick('Hours', '14');

    expect(onChange).toHaveBeenLastCalledWith('14:30');
    expect(panel()).not.toBeNull();
  });

  it('commits a minute with the current hour and closes the panel', () => {
    const { el, onChange } = field({ value: '14:30' });
    open(el);

    pick('Minutes', '05');

    expect(onChange).toHaveBeenLastCalledWith('14:05');
    expect(panel()).toBeNull();
  });

  it('moves to the next hour on ArrowDown and commits it on Enter', () => {
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    press(focused(), 'ArrowDown');
    press(focused(), 'Enter');

    expect(onChange).toHaveBeenLastCalledWith('10:30');
    expect(panel()).not.toBeNull();
  });

  it('closes on a second press of the trigger', () => {
    const { el } = field({ value: '09:30' });
    open(el);
    expect(trigger(el).getAttribute('aria-expanded')).toBe('true');

    open(el);

    expect(panel()).toBeNull();
    expect(trigger(el).getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on Escape without a change', () => {
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    press(focused(), 'Escape');

    expect(panel()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers the same columns in a bottom sheet on a narrow viewport', () => {
    narrow.phone = true;
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    expect(document.querySelector('[data-slot="popover-panel"]')).toBeNull();
    expect(document.querySelector('[data-slot="bottom-sheet"]')).not.toBeNull();

    pick('Hours', '07');

    expect(onChange).toHaveBeenLastCalledWith('07:30');
    expect(document.querySelector('[data-slot="bottom-sheet"]')).not.toBeNull();
  });
});
