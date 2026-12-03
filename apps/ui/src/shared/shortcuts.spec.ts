import { describe, expect, it } from 'vitest';

import {
  acceleratorOf,
  chordIndex,
  formatChord,
  matchesShortcut,
  MENU_COMMANDS,
  SHORTCUT_IDS,
  shortcutKeys,
  shortcutOf,
  SHORTCUTS,
} from './shortcuts';

const key = (
  code: string,
  modifiers: Partial<
    Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>
  > = {},
) => ({
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...modifiers,
});

describe('the shortcut table', () => {
  it('holds one row per id, and every chord belongs to one shortcut only', () => {
    expect(SHORTCUTS.map((shortcut) => shortcut.id)).toEqual([...SHORTCUT_IDS]);
    const chords = SHORTCUTS.flatMap((shortcut) =>
      shortcut.chords.map(formatChord),
    );
    expect(new Set(chords).size).toBe(chords.length);
  });

  it.each([
    ['close-thread', '⌘W'],
    ['close-window', '⇧⌘W'],
    ['new-thread', '⌘N'],
    ['next-waiting', '⇧⌘J'],
    ['toggle-sidebar', '⌘B'],
    ['settings', '⌘,'],
    ['shortcuts', '⌘/'],
    ['debug-log', '⌥⌘L'],
  ] as const)('writes %s as %s', (id, keys) => {
    expect(formatChord(shortcutOf(id).chords[0]!)).toBe(keys);
  });

  it('lists the terminal under ⌘J and ⌃` both, and the thread numbers as one span', () => {
    expect(shortcutKeys(shortcutOf('terminal'))).toEqual(['⌘J', '⌃`']);
    expect(shortcutKeys(shortcutOf('thread-by-number'))).toEqual(['⌘1…⌘9']);
  });

  it('gives the menu an Electron accelerator for every command it owns', () => {
    expect(MENU_COMMANDS.map(acceleratorOf)).toEqual([
      'Cmd+N',
      'Cmd+W',
      'Cmd+B',
      'Cmd+,',
      'Cmd+/',
    ]);
    expect(acceleratorOf('close-window')).toBe('Cmd+Shift+W');
  });
});

describe('matchesShortcut', () => {
  it('takes the exact modifiers and nothing more', () => {
    expect(matchesShortcut(key('KeyJ', { metaKey: true }), 'terminal')).toBe(
      true,
    );
    expect(
      matchesShortcut(
        key('KeyJ', { metaKey: true, shiftKey: true }),
        'terminal',
      ),
    ).toBe(false);
    expect(
      matchesShortcut(
        key('KeyJ', { metaKey: true, shiftKey: true }),
        'next-waiting',
      ),
    ).toBe(true);
    expect(matchesShortcut(key('KeyJ'), 'terminal')).toBe(false);
  });

  it('reads the key by its place, so ⇧ turning ] into } still matches', () => {
    expect(
      matchesShortcut(
        key('BracketRight', { metaKey: true, shiftKey: true }),
        'next-thread',
      ),
    ).toBe(true);
    expect(matchesShortcut(key('Tab', { ctrlKey: true }), 'next-thread')).toBe(
      true,
    );
    expect(
      matchesShortcut(
        key('Tab', { ctrlKey: true, shiftKey: true }),
        'previous-thread',
      ),
    ).toBe(true);
  });

  it('tells which digit of ⌘1…⌘9 was pressed', () => {
    expect(
      chordIndex(key('Digit3', { metaKey: true }), 'thread-by-number'),
    ).toBe(2);
    expect(chordIndex(key('Digit3'), 'thread-by-number')).toBe(-1);
  });
});
