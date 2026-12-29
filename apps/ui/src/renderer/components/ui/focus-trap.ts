/** What a focus trap treats as focusable. */
export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The controls of `container` Tab visits, in order. A control a roving
 * tabindex has taken out of the tab order (`tabindex="-1"`) is not a stop, nor
 * is one inside an `inert` part.
 */
export function tabStops(container: HTMLElement): HTMLElement[] {
  return [
    ...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ].filter(
    (element) => element.tabIndex >= 0 && element.closest('[inert]') === null,
  );
}

/** Marks a last tab stop that stands after a frame: Shift+Tab goes on from it into the frame, which only the browser itself can do. */
export const TAB_PASSES_THROUGH = 'data-tab-passes-through';

/**
 * Keeps Tab and Shift+Tab inside `container`: from its last tab stop Tab goes to
 * its first, and back.
 */
export function trapTab(
  container: HTMLElement,
  event: React.KeyboardEvent | KeyboardEvent,
): void {
  if (event.key !== 'Tab') {
    return;
  }
  const stops = tabStops(container);
  if (stops.length === 0) {
    event.preventDefault();
    return;
  }
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  const active = document.activeElement;
  if (event.shiftKey && active?.contains(first)) {
    if (!last.hasAttribute(TAB_PASSES_THROUGH)) {
      event.preventDefault();
    }
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
