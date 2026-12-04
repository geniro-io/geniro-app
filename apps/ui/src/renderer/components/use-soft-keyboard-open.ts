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
 * with the browser's own toolbars.
 */
export function useSoftKeyboardOpen(): boolean {
  const touch = useMediaQuery('(pointer: coarse)');
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    if (!touch) {
      setTyping(false);
      return;
    }
    const read = (): void => setTyping(takesTyping(document.activeElement));
    // While `focusout` runs the focus already sits on the body, so the field
    // it is moving to is read from the event: a move between two fields keeps
    // the keyboard up instead of flashing the tab bar back for a frame.
    const leave = (event: FocusEvent): void =>
      setTyping(
        takesTyping(
          event.relatedTarget instanceof Element ? event.relatedTarget : null,
        ),
      );
    read();
    document.addEventListener('focusin', read);
    document.addEventListener('focusout', leave);
    return () => {
      document.removeEventListener('focusin', read);
      document.removeEventListener('focusout', leave);
    };
  }, [touch]);

  return touch && typing;
}
