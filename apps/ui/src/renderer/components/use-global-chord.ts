import { useEffect, useRef } from 'react';

import {
  type Chord,
  matchesShortcut,
  type ShortcutId,
} from '../../shared/shortcuts';

const CHORD_FREE_SCOPES =
  '[data-slot="inline-rename"], [data-inline-rename], [role="dialog"][aria-modal="true"]';

export function chordBlockedAt(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest(CHORD_FREE_SCOPES) !== null
  );
}

/**
 * An app-wide keyboard chord: `onFire` runs when `matches` accepts a keydown
 * anywhere in the window.
 *
 * In the CAPTURE phase and stopped there, so a focused editor or the terminal
 * emulator never sees the chord (inside a terminal it would otherwise reach the
 * shell). Skipped while a name is being typed in place, where acting on the
 * chord would take the field with it and save the half-typed name on its way
 * out — and inside a modal dialog, which traps focus and would be left over a
 * screen that changed beneath it.
 */
export function useGlobalChord(
  matches: (event: KeyboardEvent) => boolean,
  onFire: () => void,
): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!chordBlockedAt(event.target) && matches(event)) {
        event.preventDefault();
        event.stopPropagation();
        onFire();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [matches, onFire]);
}

const TYPING_SCOPES =
  'input, textarea, select, [contenteditable="true"], [data-slot="terminal-body"], [data-slot="browser-pane"]';

/** Focus is where a key edits text or goes to a shell or a page, so caret keys keep their own meaning. */
export function typingAt(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(TYPING_SCOPES) !== null;
}

export function replayChord({ code, meta, ctrl, alt, shift }: Chord): void {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', {
      code,
      metaKey: meta === true,
      ctrlKey: ctrl === true,
      altKey: alt === true,
      shiftKey: shift === true,
      bubbles: true,
      cancelable: true,
    }),
  );
}

/** A handler that answers `false` leaves the key to whatever has focus. */
export type ShortcutHandler = (event: KeyboardEvent) => boolean | void;

export type ShortcutHandlers = Partial<Record<ShortcutId, ShortcutHandler>>;

/**
 * Several of the shared table's shortcuts behind one capture listener, on the
 * same terms as {@link useGlobalChord}. Each render's handlers are the ones a
 * key reaches, so a screen that re-renders often does not re-subscribe.
 */
export function useShortcuts(
  handlers: ShortcutHandlers,
  enabled: boolean,
): void {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const onKey = (event: KeyboardEvent): void => {
      if (chordBlockedAt(event.target)) {
        return;
      }
      for (const [id, handler] of Object.entries(latest.current)) {
        if (
          handler !== undefined &&
          matchesShortcut(event, id as ShortcutId) &&
          handler(event) !== false
        ) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enabled]);
}
