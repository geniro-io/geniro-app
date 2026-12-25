import { takesTyping } from './use-soft-keyboard-open';

let keyboardSeen = false;

/**
 * Watches for a key pressed while focus is outside every field that takes
 * typing. Only a hardware keyboard presses one there: an on-screen keyboard is
 * up only while such a field holds focus. Returns the stop, which forgets what
 * it saw.
 */
export function watchHardwareKeyboard(): () => void {
  const onKey = (event: KeyboardEvent): void => {
    if (!takesTyping(event.target instanceof Element ? event.target : null)) {
      keyboardSeen = true;
    }
  };
  document.addEventListener('keydown', onKey, true);
  return () => {
    document.removeEventListener('keydown', onKey, true);
    keyboardSeen = false;
  };
}

/**
 * Whether focusing `node` by script raises the on-screen keyboard: a field that
 * takes typing on a touch screen, unless a hardware keyboard was used here,
 * with which a focused field raises nothing.
 */
export function focusRaisesKeyboard(node: Element | null): boolean {
  return (
    !keyboardSeen &&
    window.matchMedia?.('(pointer: coarse)').matches === true &&
    takesTyping(node)
  );
}

/**
 * A focus that brings the keyboard up: a field taken from something that held
 * none. What follows the focus may wait for the keyboard, or it moves twice.
 */
export function focusBringsKeyboard({
  type,
  target,
  relatedTarget,
}: FocusEvent): boolean {
  return (
    type === 'focusin' &&
    focusRaisesKeyboard(target instanceof Element ? target : null) &&
    !takesTyping(relatedTarget instanceof Element ? relatedTarget : null)
  );
}
