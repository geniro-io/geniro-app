// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as narrowViewport from '../use-narrow-viewport';
import { TimeField } from './time-field';

const narrow = vi.hoisted(() => ({ phone: false }));
vi.mock('../use-narrow-viewport', async (importOriginal) => ({
  ...(await importOriginal<typeof narrowViewport>()),
  useNarrowViewport: () => narrow.phone,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  const next = document.createElement('div');
  document.body.appendChild(next);
  const nextRoot = createRoot(next);
  root = nextRoot;
  container = next;
  act(() => {
    nextRoot.render(element);
  });
  return next;
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
  narrow.phone = false;
});

function field(over: { value: string; disabled?: boolean }): {
  el: HTMLDivElement;
  onChange: ReturnType<typeof vi.fn>;
} {
  const onChange = vi.fn();
  const el = render(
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

const trigger = (el: HTMLElement): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>('[data-menu-trigger]')!;

const open = (el: HTMLElement): void => {
  act(() => {
    trigger(el).click();
  });
};

const panel = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[role="dialog"]');

const column = (name: Column): HTMLElement =>
  document.querySelector<HTMLElement>(
    `[role="listbox"][aria-label="${name}"]`,
  )!;

const options = (name: Column): HTMLElement[] => [
  ...column(name).querySelectorAll<HTMLElement>('[role="option"]'),
];

const selectedTexts = (name: Column): (string | null)[] =>
  options(name)
    .filter((option) => option.getAttribute('aria-selected') === 'true')
    .map((option) => option.textContent);

const pick = (name: Column, text: string): void => {
  const option = options(name).find((item) => item.textContent === text);
  act(() => {
    option!.click();
  });
};

const press = (target: Element, key: string): void => {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  });
};

const focused = (): Element => document.activeElement!;

describe('TimeField', () => {
  it('shows the value, or the placeholder while there is none', () => {
    expect(trigger(field({ value: '09:30' }).el).textContent).toBe('09:30');
    expect(trigger(field({ value: '' }).el).textContent).toBe('--:--');
  });

  it('lists every hour and minute, and marks the current ones', () => {
    const { el } = field({ value: '09:30' });
    open(el);

    expect(options('Hours')).toHaveLength(24);
    expect(options('Hours')[0]!.textContent).toBe('00');
    expect(options('Hours')[23]!.textContent).toBe('23');
    expect(options('Minutes')).toHaveLength(60);
    expect(options('Minutes')[59]!.textContent).toBe('59');
    expect(selectedTexts('Hours')).toEqual(['09']);
    expect(selectedTexts('Minutes')).toEqual(['30']);
  });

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

  it('commits an hour with minute 00 when there is no value yet', () => {
    const { el, onChange } = field({ value: '' });
    open(el);

    pick('Hours', '07');

    expect(onChange).toHaveBeenLastCalledWith('07:00');
  });

  it('focuses the current hour when it opens', () => {
    const { el } = field({ value: '09:30' });
    open(el);

    expect(focused().getAttribute('role')).toBe('option');
    expect(focused().textContent).toBe('09');
  });

  it('moves to the next hour on ArrowDown and commits it on Enter', () => {
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    press(focused(), 'ArrowDown');
    press(focused(), 'Enter');

    expect(onChange).toHaveBeenLastCalledWith('10:30');
    expect(panel()).not.toBeNull();
  });

  it.each([
    ['00:30', 'ArrowUp', '00'],
    ['23:30', 'ArrowDown', '23'],
    ['09:30', 'ArrowUp', '08'],
    ['09:30', 'Home', '00'],
    ['09:30', 'End', '23'],
  ])('from %s, %s focuses hour %s', (value, key, expected) => {
    const { el } = field({ value });
    open(el);

    press(focused(), key);

    expect(focused().textContent).toBe(expected);
  });

  it('commits the focused hour on Space', () => {
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    press(focused(), 'ArrowDown');
    press(focused(), ' ');

    expect(onChange).toHaveBeenLastCalledWith('10:30');
  });

  it('switches back to the hours on ArrowLeft', () => {
    const { el } = field({ value: '09:30' });
    open(el);

    press(focused(), 'ArrowRight');
    press(focused(), 'ArrowLeft');

    expect(focused().textContent).toBe('09');
  });

  it('closes on a second press of the trigger', () => {
    const { el } = field({ value: '09:30' });
    open(el);
    expect(trigger(el).getAttribute('aria-expanded')).toBe('true');

    open(el);

    expect(panel()).toBeNull();
    expect(trigger(el).getAttribute('aria-expanded')).toBe('false');
  });

  it('switches column on ArrowRight and keeps the minute it lands on', () => {
    const { el } = field({ value: '09:30' });
    open(el);

    press(focused(), 'ArrowRight');

    expect(focused().textContent).toBe('30');
  });

  it('closes on Escape without a change', () => {
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    press(focused(), 'Escape');

    expect(panel()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('gives focus back to the trigger once a minute is picked', () => {
    const { el } = field({ value: '14:30' });
    open(el);

    pick('Minutes', '05');

    expect(document.activeElement).toBe(trigger(el));
  });

  it('does not open while disabled', () => {
    const { el } = field({ value: '09:30', disabled: true });
    open(el);

    expect(panel()).toBeNull();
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
