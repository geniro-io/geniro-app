import { act } from 'react';

import { settle } from './settle';

export function dispatchClick(el: HTMLElement): void {
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

export async function pressElement(target: HTMLElement): Promise<void> {
  await act(async () => {
    target.click();
  });
}

export const pressKey = (
  key: string,
  init: KeyboardEventInit = {},
): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    document.activeElement?.dispatchEvent(event);
  });
  return event;
};

export async function dispatchClickAsync(target: HTMLElement): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

export const pressEscape = (): void =>
  act(() => {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  });

export async function pressAndSettle(target: HTMLElement): Promise<void> {
  await pressElement(target);
  await settle();
}

export async function pressFoundAndSettle(
  target: HTMLElement | undefined,
): Promise<void> {
  if (target === undefined) {
    throw new Error('nothing to press');
  }
  await pressAndSettle(target);
}
