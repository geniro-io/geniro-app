import { act } from 'react';

export function typeText(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')!.set!;
  act(() => {
    setter.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

export function typeFirstFour(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')!.set!;
  for (const end of [1, 2, 3, 4].map((n) => text.slice(0, n))) {
    act(() => {
      setter.call(field, field.value + end.slice(-1));
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
}

export function typeIntoTextarea(el: HTMLElement, text: string): void {
  typeText(el.querySelector('textarea')!, text);
}
