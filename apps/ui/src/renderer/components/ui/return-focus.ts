import * as React from 'react';

/**
 * Gives focus back to what held it when an overlay opened, once closing the
 * overlay dropped it to the page. A layout cleanup, so a dialog opened by the
 * pick records the opener and an `autoFocus` field still wins.
 */
export function useReturnFocus(
  open: boolean,
  fallback?: () => HTMLElement | null | undefined,
): void {
  const fallbackRef = React.useRef(fallback);
  fallbackRef.current = fallback;
  React.useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const prior = document.activeElement;
    const target =
      prior instanceof HTMLElement && prior !== document.body
        ? prior
        : (fallbackRef.current?.() ?? null);
    return () => {
      const active = document.activeElement;
      if (
        target?.isConnected &&
        (active === null || active === document.body)
      ) {
        target.focus({ preventScroll: true });
      }
    };
  }, [open]);
}
