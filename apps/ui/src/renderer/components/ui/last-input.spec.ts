// @vitest-environment jsdom
import './last-input';

import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { compiledStyles } from '../../__tests__/compiled-styles';

const RING_CLASSES = [
  'focus-outline',
  'focus-outline-inset',
  'focus-visible:ring-2',
];
let ringSelectors: string[] = [];

beforeAll(async () => {
  const css = await compiledStyles(RING_CLASSES);
  ringSelectors = RING_CLASSES.map((name) => {
    const escaped = name.replace(':', '\\:');
    const rule = css.slice(css.indexOf(`.${escaped}`));
    const at = rule.indexOf(':is(:focus-visible');
    // `:focus`: a browser answers `:focus-visible` for a focus the app moved by itself too, jsdom does not.
    return `.${escaped}${rule.slice(at, rule.indexOf('{', at)).trim()}`.replace(
      ':focus-visible',
      ':focus',
    );
  });
});

afterEach(() => {
  document.dispatchEvent(new Event('pointerdown'));
  document.body.replaceChildren();
});

function control<T extends keyof HTMLElementTagNameMap>(
  tag: T,
): HTMLElementTagNameMap[T] {
  const element = document.createElement(tag);
  element.className = RING_CLASSES.join(' ');
  document.body.append(element);
  return element;
}

function rings(element: Element): boolean {
  const drawn = ringSelectors.map((selector) => element.matches(selector));
  expect(new Set(drawn).size).toBe(1);
  return drawn[0]!;
}

function press(key: string, init: KeyboardEventInit = {}): void {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, ...init }),
  );
}

function release(key: string): void {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keyup', { key, bubbles: true }),
  );
}

describe('the focus ring', () => {
  it('stays off a button the app focuses by itself, before any input and after a press', () => {
    const button = control('button');
    button.focus();
    expect(rings(button)).toBe(false);

    press('Tab');
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    button.focus();
    expect(rings(button)).toBe(false);
  });

  it.each(['Tab', 'ArrowRight'])('is drawn once %s moves about', (key) => {
    const [from, to] = [control('button'), control('button')];
    from.focus();
    press(key);
    to.focus();
    expect(rings(to)).toBe(true);
  });

  it('stays off a button focused after typing, Enter or a shortcut', () => {
    const [field, button] = [control('textarea'), control('button')];
    field.focus();
    for (const [key, init] of [
      ['a', {}],
      ['ArrowLeft', {}],
      ['Tab', {}],
      ['Enter', {}],
      ['ArrowUp', { metaKey: true }],
    ] as const) {
      press(key, init);
      release(key);
    }
    button.focus();
    expect(rings(button)).toBe(false);
  });

  it('is drawn when Tab leaves a text field', () => {
    const [field, button] = [control('textarea'), control('button')];
    field.focus();
    press('Tab');
    button.focus();
    release('Tab');
    expect(rings(button)).toBe(true);
  });

  it('always marks the text field that takes typing', () => {
    const field = control('input');
    field.focus();
    expect(rings(field)).toBe(true);
  });
});
