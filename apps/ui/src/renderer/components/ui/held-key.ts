/**
 * Swallows the auto-repeat of a key that is already down as something opens
 * under it: Enter held on the control that opened a dialog or a panel would
 * otherwise repeat onto the control that took focus and press it. It ends by
 * itself at the next fresh key press or any key release, and the returned
 * function ends it sooner.
 */
export function swallowHeldKey(): () => void {
  const stop = (): void => {
    document.removeEventListener('keydown', swallowRepeat, true);
    document.removeEventListener('keyup', stop, true);
  };
  const swallowRepeat = (event: KeyboardEvent): void => {
    if (event.repeat) {
      event.preventDefault();
      event.stopPropagation();
    } else {
      stop();
    }
  };
  document.addEventListener('keydown', swallowRepeat, true);
  document.addEventListener('keyup', stop, true);
  return stop;
}
