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

/** A settled card starts folded to its header and summary: a press on its header opens it. */
export function openFold(el: HTMLElement): HTMLElement {
  const toggles = el.querySelectorAll<HTMLButtonElement>(
    '[data-slot="question-card-toggle"], [data-slot="settled-card-toggle"]',
  );
  for (const toggle of toggles) {
    if (toggle.getAttribute('aria-expanded') === 'false') {
      act(() => {
        toggle.click();
      });
    }
  }
  return el;
}

/** The fold toggle a card draws: a settled card's header, or a question card's. */
export function foldToggleOf(el: HTMLElement): HTMLButtonElement | null {
  return el.querySelector<HTMLButtonElement>(
    '[data-slot="question-card-toggle"], [data-slot="settled-card-toggle"]',
  );
}

/** One press on the card's fold toggle: opens a folded card, folds an open one. */
export function pressFold(el: HTMLElement): HTMLElement {
  const toggle = foldToggleOf(el);
  if (toggle !== null) {
    act(() => {
      toggle.click();
    });
  }
  return el;
}

/** A card's verdict line, drawn at its foot: who answered, what came of it, the note sent. */
export function verdictOf(el: HTMLElement): HTMLElement {
  return el.querySelector<HTMLElement>('[data-slot="card-verdict"]')!;
}

/** The answer buttons a card draws: its footer's, not the Show details of its input. */
export function answerButtonsOf(el: HTMLElement): HTMLButtonElement[] {
  return [
    ...el.querySelectorAll<HTMLButtonElement>('[data-slot="button"]'),
  ].filter((button) => button.textContent !== 'Show details');
}

/** What a folded card's line says: what happened, then what it was about. */
export function settledLineOf(el: HTMLElement): string {
  const toggle = foldToggleOf(el)!;
  const line = toggle.closest('[data-slot="receipt"]') ?? toggle;
  return [
    line.querySelector('[data-slot="receipt-verb"]')?.textContent,
    line.querySelector('[data-slot="receipt-name"]')?.textContent,
    line.querySelector('[data-receipt="detail"]')?.textContent,
  ]
    .filter((part) => part !== undefined && part !== null)
    .join(' · ');
}
