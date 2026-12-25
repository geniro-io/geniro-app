let pointerLast = false;

if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    () => {
      pointerLast = true;
    },
    true,
  );
  document.addEventListener(
    'keydown',
    () => {
      pointerLast = false;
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
