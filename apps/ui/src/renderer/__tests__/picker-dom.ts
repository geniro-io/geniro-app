import type { ReactElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

/** Renders one element into a fresh container on the body, replacing the last one. */
export function mount(element: ReactElement): HTMLDivElement {
  unmountAll();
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

/** Unmounts what `mount` rendered; a spec calls it from afterEach. */
export function unmountAll(): void {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
}

export const trigger = (el: HTMLElement): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>('[data-menu-trigger]')!;

export function openPicker(el: HTMLElement): void {
  act(() => {
    trigger(el).click();
  });
}

/** The open picker: a popover on a desktop, a bottom sheet on a phone. */
export const pickerPanel = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[role="dialog"]');

export function click(target: Element): void {
  act(() => {
    (target as HTMLElement).click();
  });
}

export function press(target: Element, key: string): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  });
}

export const focused = (): Element => document.activeElement!;

const LONG_DAY: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
};

/** The day button of an open date grid, named by its long date. */
export const dayCell = (day: Date): HTMLButtonElement =>
  document.querySelector<HTMLButtonElement>(
    `[data-slot="date-field-day"][aria-label="${day.toLocaleDateString(undefined, LONG_DAY)}"]`,
  )!;
