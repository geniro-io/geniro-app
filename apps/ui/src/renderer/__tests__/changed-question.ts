import { act } from 'react';
import { expect } from 'vitest';

import { DOUBLE_TAP_MS } from '../components/ui/dialog';

/** Waits until a press is no longer taken for the second tap of a double tap. */
export function pastDoubleTap(): Promise<void> {
  return act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, DOUBLE_TAP_MS + 20);
    });
  });
}

/** Enter as a held key repeats it; whether the focused control took it. */
export function repeatEnter(): boolean {
  const event = new KeyboardEvent('keydown', {
    key: 'Enter',
    repeat: true,
    bubbles: true,
    cancelable: true,
  });
  act(() => {
    document.activeElement!.dispatchEvent(event);
  });
  return !event.defaultPrevented;
}

/**
 * The open confirm asks something else than the press before answered: it
 * stands on Cancel and neither the held key nor the second tap on
 * `confirm` answers it.
 */
export async function expectAskedAnew(confirm: HTMLElement): Promise<void> {
  expect(document.activeElement?.textContent?.trim()).toMatch(
    /^(Cancel|Close)$/,
  );
  expect(repeatEnter()).toBe(false);
  await act(async () => confirm.click());
}
