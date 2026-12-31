import { act } from 'react';

const click = (selector: string): void => {
  act(() => {
    document.querySelector<HTMLElement>(selector)!.click();
  });
};

/** The ways out of a Dialog that press none of the window's own buttons. */
export const DIALOG_EXITS = [
  { exit: '✕', leave: () => click('[data-slot="dialog-close"]') },
  {
    exit: 'Escape',
    leave: () => {
      act(() => {
        (document.activeElement ?? document).dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        );
      });
    },
  },
  { exit: 'a press outside', leave: () => click('[role="dialog"]') },
];

/** A window opened by a press: opened by a key, its first "?" shows its hint, which takes the first Escape. */
export function lastInputWasPointer(): void {
  document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
}

export const leaveAsked = (): boolean =>
  document.body.textContent.includes('Leave without saving?');

export function pressButton(name: string): void {
  act(() => {
    [...document.querySelectorAll('button')]
      .find((button) => button.textContent.trim() === name)!
      .click();
  });
}

export const fieldValue = (selector: string): string =>
  document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
    .value;

export function typeInto(selector: string, value: string): void {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    selector,
  )!;
  act(() => {
    field.focus();
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field) as object,
      'value',
    )!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
