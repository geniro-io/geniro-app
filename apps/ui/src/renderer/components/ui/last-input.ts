import { takesTyping } from '../use-soft-keyboard-open';

const NAVIGATION_KEYS = new Set([
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

let pointerLast = false;
let keyHeldInField = false;

function setKeyboardNavigation(on: boolean): void {
  document.documentElement.toggleAttribute('data-keyboard-nav', on);
}

if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    () => {
      pointerLast = true;
      keyHeldInField = false;
      setKeyboardNavigation(false);
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (event) => {
      pointerLast = false;
      const navigates =
        NAVIGATION_KEYS.has(event.key) && !event.metaKey && !event.ctrlKey;
      keyHeldInField =
        navigates &&
        takesTyping(event.target instanceof Element ? event.target : null);
      if (navigates && !keyHeldInField) {
        setKeyboardNavigation(true);
      }
    },
    true,
  );
  document.addEventListener(
    'keyup',
    () => {
      keyHeldInField = false;
    },
    true,
  );
  // In a field these keys move the caret or take a suggestion, so there only one that moves the focus navigates.
  document.addEventListener(
    'focusin',
    () => {
      if (keyHeldInField) {
        setKeyboardNavigation(true);
      }
    },
    true,
  );
}

/**
 * Whether the user's last input was a pointer press rather than a key.
 * `:focus-visible` cannot say it: a control the keyboard focused keeps
 * matching it after Esc hands focus back to it, so a mouse click or a tap on
 * that same control still reads as a key press.
 */
export function pointerWasLastInput(): boolean {
  return pointerLast;
}
