import { act } from 'react';

/** A settled card is drawn as its receipt: a press opens the card under it. */
export function openReceipt(el: HTMLElement): HTMLElement {
  const receipt = el.querySelector<HTMLButtonElement>(
    '[data-slot="receipt"] button',
  );
  if (receipt !== null && receipt.getAttribute('aria-expanded') === 'false') {
    act(() => {
      receipt.click();
    });
  }
  return el;
}

/** The answer buttons a card draws: its footer's, not the Show raw of its input. */
export function answerButtonsOf(el: HTMLElement): HTMLButtonElement[] {
  return [
    ...el.querySelectorAll<HTMLButtonElement>('[data-slot="button"]'),
  ].filter((button) => button.textContent !== 'Show raw');
}
