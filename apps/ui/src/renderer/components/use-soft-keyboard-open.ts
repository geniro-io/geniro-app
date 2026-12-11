import { useEffect, useState } from 'react';

import { useMediaQuery } from './use-media-query';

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

/**
 * Whether the on-screen keyboard is up: a field that takes typing holds the
 * focus on a touch screen, which is exactly when the platform raises it. Read
 * from the focus rather than from a shrunken viewport, whose size also moves
 * with the browser's own toolbars. It also re-reads on page changes: WebKit sends
 * no focusout for a removed field.
 */
export function useSoftKeyboardOpen(): boolean {
  const touch = useMediaQuery('(pointer: coarse)');
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    if (!touch) {
      setTyping(false);
      return;
    }
    // A tap blurs the field on its mousedown; its mouseup and click land
    // after, where the finger was. Drawing the tab bar back in between moves
    // the button the tap was for, so a close met mid-tap waits for it to end.
    let pressing = false;
    let closeOwed = false;
    let release: ReturnType<typeof setTimeout> | undefined;
    const watch = new MutationObserver(() => read());
    const settle = (next: boolean): void => {
      if (!next && pressing) {
        closeOwed = true;
        return;
      }
      closeOwed = false;
      setTyping(next);
      if (next) {
        watch.observe(document.body, { childList: true, subtree: true });
      } else {
        watch.disconnect();
      }
    };
    const read = (): void => settle(takesTyping(document.activeElement));
    // While `focusout` runs the focus already sits on the body, so the field
    // it is moving to is read from the event: a move between two fields keeps
    // the keyboard up instead of flashing the tab bar back for a frame.
    const leave = (event: FocusEvent): void =>
      settle(
        takesTyping(
          event.relatedTarget instanceof Element ? event.relatedTarget : null,
        ),
      );
    const press = (): void => {
      pressing = true;
    };
    // The click follows its mouseup in the same task, so a zero timeout runs
    // once the tap has landed.
    const lift = (): void => {
      clearTimeout(release);
      release = setTimeout(() => {
        pressing = false;
        if (closeOwed) {
          read();
        }
      }, 0);
    };
    read();
    document.addEventListener('focusin', read);
    document.addEventListener('focusout', leave);
    document.addEventListener('mousedown', press, true);
    document.addEventListener('mouseup', lift, true);
    return () => {
      clearTimeout(release);
      watch.disconnect();
      document.removeEventListener('focusin', read);
      document.removeEventListener('focusout', leave);
      document.removeEventListener('mousedown', press, true);
      document.removeEventListener('mouseup', lift, true);
    };
  }, [touch]);

  return touch && typing;
}
