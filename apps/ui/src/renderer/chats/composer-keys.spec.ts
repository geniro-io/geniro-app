import { describe, expect, it } from 'vitest';

import { shortcutOf } from '../../shared/shortcuts';
import { isComposerSendKey, isComposerStopKey } from './composer-keys';

const escape = (
  init: Partial<Parameters<typeof isComposerStopKey>[0]> = {},
): Parameters<typeof isComposerStopKey>[0] => ({
  key: 'Escape',
  code: 'Escape',
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...init,
});

describe('the composer keys the shortcut list shows', () => {
  it('sends on the keys the table names Send, and not on the one it names New line', () => {
    for (const chord of shortcutOf('send').chords) {
      expect(
        isComposerSendKey({ key: chord.code, shiftKey: chord.shift ?? false }),
      ).toBe(true);
    }
    for (const chord of shortcutOf('newline').chords) {
      expect(
        isComposerSendKey({ key: chord.code, shiftKey: chord.shift ?? false }),
      ).toBe(false);
    }
  });
});

describe('isComposerStopKey', () => {
  it('stops on a bare Escape', () => {
    expect(isComposerStopKey(escape())).toBe(true);
  });

  it('leaves Escape with a modifier, and every other key, alone', () => {
    expect(isComposerStopKey(escape({ shiftKey: true }))).toBe(false);
    expect(isComposerStopKey(escape({ metaKey: true }))).toBe(false);
    expect(isComposerStopKey(escape({ key: 'Enter', code: 'Enter' }))).toBe(
      false,
    );
  });

  it('does not stop while an IME composition is being cancelled', () => {
    expect(
      isComposerStopKey(escape({ nativeEvent: { isComposing: true } })),
    ).toBe(false);
  });
});

describe('isComposerSendKey', () => {
  it('sends on a bare Enter', () => {
    expect(isComposerSendKey({ key: 'Enter', shiftKey: false })).toBe(true);
  });

  // The inversion itself: if Shift+Enter ever starts sending, the newline the
  // user types mid-message goes out as a message instead.
  it('does not send on Shift+Enter — that is the newline', () => {
    expect(isComposerSendKey({ key: 'Enter', shiftKey: true })).toBe(false);
  });

  it('still sends on the legacy Meta/Ctrl+Enter chord', () => {
    expect(
      isComposerSendKey({ key: 'Enter', shiftKey: false, keyCode: 13 }),
    ).toBe(true);
  });

  it('ignores every key that is not Enter', () => {
    for (const key of ['a', 'Escape', 'Tab', 'ArrowDown', ' ']) {
      expect(isComposerSendKey({ key, shiftKey: false })).toBe(false);
    }
  });

  // Without this branch an IME user confirming a candidate sends the message
  // mid-word — the defensive branch is only real if a test enters it.
  it('does not send while an IME composition is being confirmed', () => {
    expect(
      isComposerSendKey({
        key: 'Enter',
        shiftKey: false,
        nativeEvent: { isComposing: true },
      }),
    ).toBe(false);
  });

  it('does not send on the legacy keyCode 229 composition spelling', () => {
    expect(
      isComposerSendKey({ key: 'Enter', shiftKey: false, keyCode: 229 }),
    ).toBe(false);
  });

  it('sends when the event carries an explicitly finished composition', () => {
    expect(
      isComposerSendKey({
        key: 'Enter',
        shiftKey: false,
        nativeEvent: { isComposing: false },
      }),
    ).toBe(true);
  });
});
