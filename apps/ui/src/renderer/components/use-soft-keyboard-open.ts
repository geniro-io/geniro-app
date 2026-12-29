import { useSyncExternalStore } from 'react';

import { useMediaQuery } from './use-media-query';
import { watchPress } from './watch-press';

const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  'email',
  'number',
  'password',
  'search',
  'tel',
  'text',
  'url',
]);

/** Whether this element takes typing, so a touch screen raises its keyboard for it. */
export function takesTyping(node: Element | null): boolean {
  if (!(node instanceof HTMLElement)) {
    return false;
  }
  if (node.isContentEditable) {
    return true;
  }
  if (node instanceof HTMLTextAreaElement) {
    return !node.readOnly && !node.disabled;
  }
  if (node instanceof HTMLInputElement) {
    return !node.readOnly && !node.disabled && TEXT_INPUT_TYPES.has(node.type);
  }
  return false;
}

/** More than a browser's own toolbars take, less than any phone keyboard. */
export const KEYBOARD_MIN_PX = 150;
/** The longest a keyboard takes to slide in and resize the visible viewport. */
export const KEYBOARD_RISE_MS = 1000;

const readers = new Set<() => void>();
let open = false;
/** Px of its height the window has given the keyboard and not yet had back. */
let taken = 0;
/** The field typed in while the keyboard has taken its room; null while it only rises. */
let typedField: HTMLElement | null = null;
let stopWatching: (() => void) | null = null;

function publish(
  nextOpen: boolean,
  nextTaken: number,
  nextField: HTMLElement | null,
): void {
  if (nextOpen !== open || nextTaken !== taken || nextField !== typedField) {
    open = nextOpen;
    taken = nextTaken;
    typedField = nextField;
    readers.forEach((reader) => reader());
  }
}

/** Judged against the tallest seen at this window width. */
function lostKeyboardRoom(height: () => number): () => boolean {
  let tallest = { width: 0, height: 0 };
  return () => {
    const width = document.documentElement.clientWidth;
    const now = height();
    tallest = {
      width,
      height: width === tallest.width ? Math.max(tallest.height, now) : now,
    };
    return tallest.height - now >= KEYBOARD_MIN_PX;
  };
}

function watchKeyboard(): () => void {
  const viewport = window.visualViewport;
  const cutByKeyboard =
    viewport === null || viewport === undefined
      ? (): boolean => true
      : lostKeyboardRoom(() => viewport.height * viewport.scale);
  // A browser may shrink the whole window for its keyboard instead of covering
  // a part of it. `rest` is the window as last seen with no keyboard in it.
  const root = document.documentElement;
  let rest = { width: root.clientWidth, height: root.clientHeight };
  let cut = cutByKeyboard();
  let focused = false;
  let rising: ReturnType<typeof setTimeout> | undefined;
  // A tap blurs the field on its mousedown; its mouseup and click land
  // after, where the finger was. Drawing the tab bar back in between moves
  // the button the tap was for, so a close met mid-tap waits for it to end.
  let closeOwed = false;
  // A keyboard closing in steps counts as gone while the window is still short.
  let returning = false;
  let awaited: number | null = null;
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  const stopAwaiting = (): void => {
    clearTimeout(giveUp);
    awaited = null;
  };
  const awaitWindow = (height: number): void => {
    if (height === awaited) {
      return;
    }
    stopAwaiting();
    awaited = height;
    // A browser's toolbar may keep a part of the window for good.
    giveUp = setTimeout(() => {
      returning = false;
      rest = { width: root.clientWidth, height: root.clientHeight };
      read();
    }, KEYBOARD_RISE_MS);
  };
  const press = watchPress(() => {
    if (closeOwed) {
      read();
    }
  });
  const watch = new MutationObserver(() => read());
  const settle = (node: Element | null): void => {
    const field = takesTyping(node);
    if (field !== focused) {
      focused = field;
      clearTimeout(rising);
      rising = undefined;
      if (field) {
        rising = setTimeout(() => {
          rising = undefined;
          read();
        }, KEYBOARD_RISE_MS);
        watch.observe(document.body, { childList: true, subtree: true });
      } else {
        watch.disconnect();
      }
    }
    const { clientWidth: width, clientHeight: height } = root;
    if (!cut) {
      // A rising keyboard shrinks a typed-in window before it counts as cut.
      const growOnly = (field || returning) && width === rest.width;
      rest = {
        width,
        height: growOnly ? Math.max(rest.height, height) : height,
      };
    }
    const up = field && (cut || rising !== undefined);
    closeOwed = !up && press.held();
    if (!closeOwed) {
      const short = Math.max(0, rest.height - height);
      returning = short > 0 && (up || returning);
      publish(
        up,
        up || returning ? short : 0,
        up && cut && node instanceof HTMLElement ? node : null,
      );
      if (returning && !up) {
        awaitWindow(height);
      } else {
        stopAwaiting();
      }
    }
  };
  const read = (): void => settle(document.activeElement);
  // While `focusout` runs the focus already sits on the body, so the field
  // it is moving to is read from the event: a move between two fields keeps
  // the keyboard up instead of flashing the tab bar back for a frame.
  const leave = (event: FocusEvent): void =>
    settle(event.relatedTarget instanceof Element ? event.relatedTarget : null);
  const resized = (): void => {
    cut = cutByKeyboard();
    read();
  };
  read();
  viewport?.addEventListener('resize', resized);
  document.addEventListener('focusin', read);
  document.addEventListener('focusout', leave);
  return () => {
    press.stop();
    clearTimeout(rising);
    stopAwaiting();
    watch.disconnect();
    viewport?.removeEventListener('resize', resized);
    document.removeEventListener('focusin', read);
    document.removeEventListener('focusout', leave);
  };
}

function subscribe(reader: () => void): () => void {
  readers.add(reader);
  stopWatching ??= watchKeyboard();
  return () => {
    readers.delete(reader);
    if (readers.size === 0) {
      stopWatching?.();
      stopWatching = null;
      open = false;
      taken = 0;
      typedField = null;
    }
  };
}

const NEVER = (): (() => void) => () => {};

/**
 * Whether the on-screen keyboard is up: a field that takes typing holds the
 * focus on a touch screen and the visible viewport is cut by a keyboard. The
 * focus alone counts only while the keyboard may still be sliding in: a phone
 * browser puts its keyboard away, and a script focuses a field, with no
 * keyboard on screen. One watcher answers every reader, so the tab bar and the
 * layers above it never disagree. It also re-reads on page changes: WebKit
 * sends no focusout for a removed field.
 */
export function useSoftKeyboardOpen(): boolean {
  return useKeyboard(() => open, false);
}

/**
 * The px of its height the window has given the keyboard and not had back yet;
 * 0 under a keyboard laid over it.
 */
export function useKeyboardTakenHeight(): number {
  return useKeyboard(() => taken, 0);
}

/** What `read` finds of the field typed in while the on-screen keyboard has its room; `null` with none. */
export function useTypedUnderKeyboard<T>(
  read: (field: HTMLElement) => T | null,
): T | null {
  return useKeyboard(
    () => (typedField === null ? null : read(typedField)),
    null,
  );
}

function useKeyboard<T>(read: () => T, off: T): T {
  const touch = useMediaQuery('(pointer: coarse)');
  const value = useSyncExternalStore(touch ? subscribe : NEVER, read);
  return touch ? value : off;
}
