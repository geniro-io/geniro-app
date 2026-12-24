import { useEffect, useRef } from 'react';

/**
 * A page that opens its sections in place: opening one starts it at its top
 * with the page holding the focus; leaving it brings back the row that opened
 * it (`data-section-row`) and where the page stood.
 */
export function useSectionFocus(
  scroller: React.RefObject<HTMLElement | null>,
  section: string | null,
): void {
  const shown = useRef(section);
  const top = useRef(0);
  useEffect(() => {
    const pane = scroller.current;
    if (pane === null || section !== null) {
      return undefined;
    }
    const remember = (): void => {
      top.current = pane.scrollTop;
    };
    pane.addEventListener('scroll', remember, { passive: true });
    return () => pane.removeEventListener('scroll', remember);
  }, [scroller, section]);
  useEffect(() => {
    const from = shown.current;
    const pane = scroller.current;
    if (from === section || pane === null) {
      return;
    }
    shown.current = section;
    if (section !== null) {
      pane.scrollTop = 0;
      pane.focus({ preventScroll: true });
      return;
    }
    pane.scrollTop = top.current;
    pane
      .querySelector<HTMLElement>(`[data-section-row="${from}"]`)
      ?.focus({ preventScroll: true });
  }, [scroller, section]);
}
