import * as React from 'react';

interface OpenOverlay {
  holds: (element: Element) => boolean;
  target: HTMLElement | null;
}

/**
 * The app's content region (the shell's `main`), where focus goes once an
 * overlay closes with nothing to give it back to.
 */
export const FOCUS_HOME_SELECTOR = '[data-focus-home]';

/**
 * Whether focus rests on nothing the user picked: no element, the body, or
 * the app's content region an overlay handed it to.
 */
export function focusOnNothing(target: EventTarget | null): boolean {
  return (
    target === null ||
    target === document.body ||
    (target instanceof Element && target.matches(FOCUS_HOME_SELECTOR))
  );
}

/**
 * Moves focus to the app's content region, when focus is on nothing else. The
 * region takes focus only for this: it stops being focusable once focus leaves
 * it or a pointer is pressed, so a press on an empty part of the page still
 * leaves focus on nothing.
 */
export function focusHomeIfLost(): void {
  const home = document.querySelector<HTMLElement>(FOCUS_HOME_SELECTOR);
  if (home === null || !focusOnNothing(document.activeElement)) {
    return;
  }
  const release = (): void => {
    home.removeAttribute('tabindex');
    home.removeEventListener('blur', release);
    document.removeEventListener('pointerdown', release, true);
  };
  home.tabIndex = -1;
  home.addEventListener('blur', release);
  document.addEventListener('pointerdown', release, true);
  home.focus({ preventScroll: true });
}

/**
 * Hands focus on when the element that holds it leaves the page with its
 * owner: a Retry pressed, and its pane then drawing the data. The browser drops
 * focus to the body, so the keyboard would restart from the top of the window.
 * Focus goes to the card of the dialog or sheet the element stood in, else to
 * the app's content region, and only while it is still on nothing.
 */
export function useFocusHandOff(
  root: React.RefObject<HTMLElement | null>,
): void {
  React.useLayoutEffect(() => {
    const node = root.current;
    return () => {
      if (node === null || !node.contains(document.activeElement)) {
        return;
      }
      const scope = node.closest<HTMLElement>('[role="dialog"]');
      queueMicrotask(() => {
        if (!focusOnNothing(document.activeElement)) {
          return;
        }
        const card =
          scope?.isConnected === true
            ? scope.matches('[tabindex]')
              ? scope
              : scope.querySelector<HTMLElement>('[tabindex="-1"]')
            : null;
        if (card === null) {
          focusHomeIfLost();
        } else {
          card.focus({ preventScroll: true });
        }
      });
    };
  }, [root]);
}

/** The overlays open now that named what they hold, each with where focus goes back to. */
const openOverlays = new Set<OpenOverlay>();

/**
 * Where focus goes back to once the open overlay holding `element` has gone,
 * or null when none holds it: a dialog opened from a sheet's row gives focus
 * there on close, since the row has gone with its sheet.
 */
export function returnTargetOf(element: Element | null): HTMLElement | null {
  if (element === null) {
    return null;
  }
  for (const overlay of openOverlays) {
    if (overlay.holds(element)) {
      return overlay.target;
    }
  }
  return null;
}

/**
 * Gives focus back to what held it when an overlay opened, once closing the
 * overlay dropped it to the page. A layout cleanup, so a dialog opened by the
 * pick records the opener and an `autoFocus` field still wins. `holder` is the
 * overlay's own element, for {@link returnTargetOf}.
 */
export function useReturnFocus(
  open: boolean,
  fallback?: () => HTMLElement | null | undefined,
  holder?: () => Element | null | undefined,
): void {
  const fallbackRef = React.useRef(fallback);
  fallbackRef.current = fallback;
  const holderRef = React.useRef(holder);
  holderRef.current = holder;
  React.useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const prior = document.activeElement;
    const target =
      prior instanceof HTMLElement && !focusOnNothing(prior)
        ? prior
        : (fallbackRef.current?.() ?? null);
    const overlay: OpenOverlay = {
      holds: (element) => holderRef.current?.()?.contains(element) ?? false,
      target,
    };
    openOverlays.add(overlay);
    return () => {
      openOverlays.delete(overlay);
      const active = document.activeElement;
      const heldFocus =
        (holderRef.current?.()?.contains(active) ?? false) || active === target;
      if (target?.isConnected && (focusOnNothing(active) || heldFocus)) {
        target.focus({ preventScroll: true });
      }
      if (heldFocus) {
        queueMicrotask(focusHomeIfLost);
      }
    };
  }, [open]);
}
