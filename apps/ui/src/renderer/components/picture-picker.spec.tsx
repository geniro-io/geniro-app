// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PicturePicker } from './picture-picker';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const OPTIONS = [
  { value: 'one', label: 'One', picture: null },
  { value: 'two', label: 'Two', picture: null },
  { value: 'three', label: 'Three', picture: null },
] as const;

type Value = (typeof OPTIONS)[number]['value'];

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(
  value: Value,
  onSelect: (next: Value) => void,
  disabled = false,
): HTMLButtonElement[] {
  act(() => {
    root.render(
      <PicturePicker
        id="pick"
        label="A choice"
        value={value}
        options={OPTIONS}
        disabled={disabled}
        onSelect={onSelect}
      />,
    );
  });
  return [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
}

function press(button: HTMLButtonElement, key: string): void {
  act(() => {
    button.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  });
}

describe('PicturePicker', () => {
  it('is one radio group named by its setting, with one tab stop', () => {
    const cards = render('two', () => undefined);

    const group = container.querySelector('#pick')!;
    expect(group.getAttribute('role')).toBe('radiogroup');
    expect(group.getAttribute('aria-label')).toBe('A choice');
    expect(cards.map((card) => card.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(cards.map((card) => card.tabIndex)).toEqual([-1, 0, -1]);
    expect(cards.map((card) => card.textContent)).toEqual([
      'One',
      'Two',
      'Three',
    ]);
  });

  it.each([
    ['ArrowRight', 'three'],
    ['ArrowDown', 'three'],
    ['ArrowLeft', 'one'],
    ['ArrowUp', 'one'],
    ['Home', 'one'],
    ['End', 'three'],
  ])('moves to the card %s names, chooses and focuses it', (key, chosen) => {
    const onSelect = vi.fn();
    const cards = render('two', onSelect);

    press(cards[1]!, key);

    expect(onSelect).toHaveBeenCalledExactlyOnceWith(chosen);
    expect(document.activeElement?.textContent?.toLowerCase()).toBe(chosen);
  });

  it('goes round from the last card to the first', () => {
    const onSelect = vi.fn();
    const cards = render('three', onSelect);

    press(cards[2]!, 'ArrowRight');

    expect(onSelect).toHaveBeenCalledExactlyOnceWith('one');
  });

  it('writes nothing for the card already chosen', () => {
    const onSelect = vi.fn();
    const cards = render('two', onSelect);

    act(() => cards[1]!.click());
    press(cards[1]!, 'a');

    expect(onSelect).not.toHaveBeenCalled();
    act(() => cards[0]!.click());
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('one');
  });

  it('chooses nothing while disabled', () => {
    const onSelect = vi.fn();
    const cards = render('one', onSelect, true);

    act(() => cards[1]!.click());

    expect(cards.every((card) => card.disabled)).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
