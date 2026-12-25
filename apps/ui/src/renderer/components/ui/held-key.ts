/**
 * Swallows the auto-repeat of a key that is already down as something opens
 * under it: Enter held on the control that opened a dialog or a panel would
 * otherwise repeat onto the control that took focus and press it. It ends by
 * itself at the next fresh key press or when the key that repeats is released
 * — never at another key's release, since a chord such as Shift+Enter lets go
 * of Shift first while Enter keeps repeating — and the returned function ends
 * it sooner.
 */
export function swallowHeldKey(): () => void {
  let held: string | null = null;
  const stop = (): void => {
    document.removeEventListener('keydown', swallowRepeat, true);
    document.removeEventListener('keyup', release, true);
  };
  const swallowRepeat = (event: KeyboardEvent): void => {
    if (event.repeat) {
      held ??= keyOf(event);
      event.preventDefault();
      event.stopPropagation();
    } else {
      stop();
    }
  };
  const release = (event: KeyboardEvent): void => {
    if (held !== null && keyOf(event) === held) {
      stop();
    }
  };
  document.addEventListener('keydown', swallowRepeat, true);
  document.addEventListener('keyup', release, true);
  return stop;
}

function keyOf(event: KeyboardEvent): string {
  return event.code === '' ? event.key : event.code;
}
