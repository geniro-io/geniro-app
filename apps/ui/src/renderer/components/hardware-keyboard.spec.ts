// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  focusRaisesKeyboard,
  watchHardwareKeyboard,
} from './hardware-keyboard';

function touchScreen(coarse: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: coarse && query === '(pointer: coarse)',
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
}

function pressKeyOn(target: HTMLElement): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  );
}

describe('focusRaisesKeyboard', () => {
  let field: HTMLTextAreaElement;
  let button: HTMLButtonElement;
  let stop: () => void;

  beforeEach(() => {
    field = document.createElement('textarea');
    button = document.createElement('button');
    document.body.append(field, button);
    stop = watchHardwareKeyboard();
  });

  afterEach(() => {
    stop();
    field.remove();
    button.remove();
    vi.unstubAllGlobals();
  });

  it('is true for a field on a touch screen', () => {
    touchScreen(true);
    expect(focusRaisesKeyboard(field)).toBe(true);
    expect(focusRaisesKeyboard(button)).toBe(false);
  });

  it('stays true after keys typed into a field, which an on-screen keyboard types', () => {
    touchScreen(true);
    pressKeyOn(field);
    expect(focusRaisesKeyboard(field)).toBe(true);
  });

  it('is false once a key was pressed outside every field, which only a hardware keyboard does', () => {
    touchScreen(true);
    pressKeyOn(button);
    expect(focusRaisesKeyboard(field)).toBe(false);
  });

  it('forgets the keyboard once the watch stops', () => {
    touchScreen(true);
    pressKeyOn(button);
    stop();
    expect(focusRaisesKeyboard(field)).toBe(true);
    stop = watchHardwareKeyboard();
  });

  it('is false under a mouse and keyboard', () => {
    touchScreen(false);
    expect(focusRaisesKeyboard(field)).toBe(false);
  });
});
