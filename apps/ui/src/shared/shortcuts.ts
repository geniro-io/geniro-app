export interface Chord {
  code: string;
  meta?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
}

export type ShortcutArea = 'threads' | 'tasks' | 'window' | 'composer';

export const SHORTCUT_AREA_LABELS: Record<ShortcutArea, string> = {
  threads: 'Chats',
  tasks: 'Tasks',
  window: 'Window and panels',
  composer: 'Message composer',
};

export const SHORTCUT_IDS = [
  'new-thread',
  'close-thread',
  'next-thread',
  'previous-thread',
  'thread-by-number',
  'left-chat',
  'right-chat',
  'next-waiting',
  'archive-thread',
  'rename-thread',
  'transcript-top',
  'transcript-bottom',
  'find-in-thread',
  'chat-search',
  'new-task',
  'toggle-sidebar',
  'terminal',
  'browser',
  'pick-element',
  'settings',
  'shortcuts',
  'close-window',
  'debug-log',
  'focus-composer',
  'composer-settings',
  'dictate',
  'accept-suggestion',
  'send',
  'newline',
  'stop',
] as const;

export type ShortcutId = (typeof SHORTCUT_IDS)[number];

export interface Shortcut {
  id: ShortcutId;
  area: ShortcutArea;
  label: string;
  chords: readonly Chord[];
  span?: boolean;
}

export const MENU_COMMANDS = [
  'new-thread',
  'close-thread',
  'toggle-sidebar',
  'settings',
  'shortcuts',
] as const satisfies readonly ShortcutId[];

export type MenuCommand = (typeof MENU_COMMANDS)[number];

export const PAGE_CHORD_SHORTCUTS = [
  'browser',
  'terminal',
  'chat-search',
  'thread-by-number',
  'left-chat',
  'right-chat',
] as const satisfies readonly ShortcutId[];

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export const SHORTCUTS: readonly Shortcut[] = [
  {
    id: 'new-thread',
    area: 'threads',
    label: 'New chat',
    chords: [{ code: 'KeyN', meta: true }],
  },
  {
    id: 'close-thread',
    area: 'threads',
    label:
      'Close the open chat or the half in use (the window, when none is open)',
    chords: [{ code: 'KeyW', meta: true }],
  },
  {
    id: 'next-thread',
    area: 'threads',
    label: 'Next chat in the list',
    chords: [
      { code: 'BracketRight', meta: true, shift: true },
      { code: 'Tab', ctrl: true },
    ],
  },
  {
    id: 'previous-thread',
    area: 'threads',
    label: 'Previous chat in the list',
    chords: [
      { code: 'BracketLeft', meta: true, shift: true },
      { code: 'Tab', ctrl: true, shift: true },
    ],
  },
  {
    id: 'thread-by-number',
    area: 'threads',
    label: 'Open the chat at that place in the list',
    chords: DIGITS.map((digit) => ({ code: `Digit${digit}`, meta: true })),
    span: true,
  },
  {
    id: 'left-chat',
    area: 'threads',
    label: 'Left of two open chats',
    chords: [{ code: 'ArrowLeft', meta: true, alt: true }],
  },
  {
    id: 'right-chat',
    area: 'threads',
    label: 'Right of two open chats',
    chords: [{ code: 'ArrowRight', meta: true, alt: true }],
  },
  {
    id: 'next-waiting',
    area: 'threads',
    label: 'Next chat waiting on you',
    chords: [{ code: 'KeyJ', meta: true, shift: true }],
  },
  {
    id: 'archive-thread',
    area: 'threads',
    label: 'Archive the open chat',
    chords: [{ code: 'KeyA', meta: true, alt: true }],
  },
  {
    id: 'rename-thread',
    area: 'threads',
    label: 'Rename the open chat',
    chords: [{ code: 'KeyR', meta: true, alt: true }],
  },
  {
    id: 'transcript-top',
    area: 'threads',
    label: 'Top of the conversation',
    chords: [{ code: 'ArrowUp', meta: true }],
  },
  {
    id: 'transcript-bottom',
    area: 'threads',
    label: 'Latest message',
    chords: [{ code: 'ArrowDown', meta: true }],
  },
  {
    id: 'find-in-thread',
    area: 'threads',
    label: 'Find in the open chat, or on the page while you are in the browser',
    chords: [
      { code: 'KeyF', meta: true },
      { code: 'KeyF', ctrl: true },
    ],
  },
  {
    id: 'chat-search',
    area: 'window',
    label: 'Search chats',
    chords: [
      { code: 'KeyK', meta: true },
      { code: 'KeyK', meta: true, shift: true },
      { code: 'KeyF', meta: true, shift: true },
      { code: 'KeyF', ctrl: true, shift: true },
    ],
  },
  {
    id: 'new-task',
    area: 'tasks',
    label: 'New task on the board',
    chords: [{ code: 'KeyC' }],
  },
  {
    id: 'toggle-sidebar',
    area: 'window',
    label: 'Show or hide the chats or settings list, or fold the menu',
    chords: [{ code: 'KeyB', meta: true }],
  },
  {
    id: 'terminal',
    area: 'window',
    label: 'Show or hide the terminal',
    chords: [
      { code: 'KeyJ', meta: true },
      { code: 'Backquote', ctrl: true },
    ],
  },
  {
    id: 'browser',
    area: 'window',
    label: "Show or hide the chat's browser",
    chords: [{ code: 'KeyB', meta: true, shift: true }],
  },
  {
    id: 'pick-element',
    area: 'window',
    label: 'Select an element on the page in the browser',
    chords: [{ code: 'KeyC', meta: true, shift: true }],
  },
  {
    id: 'settings',
    area: 'window',
    label: 'Settings',
    chords: [{ code: 'Comma', meta: true }],
  },
  {
    id: 'shortcuts',
    area: 'window',
    label: 'Keyboard shortcuts',
    chords: [{ code: 'Slash', meta: true }],
  },
  {
    id: 'close-window',
    area: 'window',
    label: 'Close the window',
    chords: [{ code: 'KeyW', meta: true, shift: true }],
  },
  {
    id: 'debug-log',
    area: 'window',
    label: 'Debug log',
    chords: [{ code: 'KeyL', meta: true, alt: true }],
  },
  {
    id: 'focus-composer',
    area: 'composer',
    label: 'Go to the message field',
    chords: [{ code: 'KeyH', meta: true, shift: true }],
  },
  {
    id: 'composer-settings',
    area: 'composer',
    label: 'Permissions, model and thinking',
    chords: [
      { code: 'KeyM', meta: true, shift: true },
      { code: 'KeyI', meta: true, shift: true },
      { code: 'KeyE', meta: true, shift: true },
    ],
  },
  {
    id: 'dictate',
    area: 'composer',
    label: 'Dictate: press to start and stop, or hold to talk',
    chords: [{ code: 'KeyD', meta: true }],
  },
  {
    id: 'accept-suggestion',
    area: 'composer',
    label: 'Put the suggested reply in the empty message field',
    chords: [{ code: 'Tab' }, { code: 'ArrowRight' }],
  },
  {
    id: 'send',
    area: 'composer',
    label: 'Send',
    chords: [{ code: 'Enter' }],
  },
  {
    id: 'newline',
    area: 'composer',
    label: 'New line',
    chords: [{ code: 'Enter', shift: true }],
  },
  {
    id: 'stop',
    area: 'composer',
    label: 'Stop the agent while it works',
    chords: [{ code: 'Escape' }],
  },
];

const SHORTCUT_BY_ID = new Map(
  SHORTCUTS.map((shortcut) => [shortcut.id, shortcut]),
);

export function shortcutOf(id: ShortcutId): Shortcut {
  const shortcut = SHORTCUT_BY_ID.get(id);
  if (shortcut === undefined) {
    throw new Error(`no shortcut ${id}`);
  }
  return shortcut;
}

export interface ChordEvent {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export function matchesChord(event: ChordEvent, chord: Chord): boolean {
  return (
    event.code === chord.code &&
    event.metaKey === (chord.meta ?? false) &&
    event.ctrlKey === (chord.ctrl ?? false) &&
    event.altKey === (chord.alt ?? false) &&
    event.shiftKey === (chord.shift ?? false)
  );
}

export function matchesShortcut(event: ChordEvent, id: ShortcutId): boolean {
  return shortcutOf(id).chords.some((chord) => matchesChord(event, chord));
}

export function chordIndex(event: ChordEvent, id: ShortcutId): number {
  return shortcutOf(id).chords.findIndex((chord) => matchesChord(event, chord));
}

const KEY_GLYPHS: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Slash: '/',
  Comma: ',',
  Backquote: '`',
  Tab: 'Tab',
  Escape: 'Esc',
  Enter: '↩',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

const ACCELERATOR_KEYS: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Slash: '/',
  Comma: ',',
  Backquote: '`',
  Tab: 'Tab',
  Escape: 'Esc',
  Enter: 'Enter',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};

function keyName(code: string, names: Record<string, string>): string {
  const named = names[code];
  if (named !== undefined) {
    return named;
  }
  if (code.startsWith('Key') || code.startsWith('Digit')) {
    return code.slice(code.startsWith('Key') ? 3 : 5);
  }
  throw new Error(`no key name for ${code}`);
}

export function formatChord(chord: Chord): string {
  return [
    chord.ctrl ? '⌃' : '',
    chord.alt ? '⌥' : '',
    chord.shift ? '⇧' : '',
    chord.meta ? '⌘' : '',
    keyName(chord.code, KEY_GLYPHS),
  ].join('');
}

export function shortcutKeys(shortcut: Shortcut): string[] {
  const chords = shortcut.chords;
  if (shortcut.span === true && chords.length > 1) {
    return [
      `${formatChord(chords[0]!)}…${formatChord(chords[chords.length - 1]!)}`,
    ];
  }
  return chords.map(formatChord);
}

export function primaryKeys(id: ShortcutId): string {
  return formatChord(shortcutOf(id).chords[0]!);
}

export function acceleratorOf(id: ShortcutId): string {
  return acceleratorOfChord(shortcutOf(id).chords[0]!);
}

export function acceleratorOfChord(chord: Chord): string {
  return [
    chord.meta ? 'Cmd' : null,
    chord.ctrl ? 'Ctrl' : null,
    chord.alt ? 'Alt' : null,
    chord.shift ? 'Shift' : null,
    keyName(chord.code, ACCELERATOR_KEYS),
  ]
    .filter((part) => part !== null)
    .join('+');
}
