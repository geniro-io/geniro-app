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

/** Moves focus to the app's content region, when focus is on nothing else. */
export function focusHomeIfLost(): void {
  const active = document.activeElement;
  if (active !== null && active !== document.body) {
    return;
  }
  document
    .querySelector<HTMLElement>(FOCUS_HOME_SELECTOR)
    ?.focus({ preventScroll: true });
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
      prior instanceof HTMLElement && prior !== document.body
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
      if (
        target?.isConnected &&
        (active === null ||
          active === document.body ||
          (holderRef.current?.()?.contains(active) ?? false))
      ) {
        target.focus({ preventScroll: true });
      }
    };
  }, [open]);
}
