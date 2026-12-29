import { useEffect, useRef } from 'react';

/** Where a page of sections stands while no section is open. */
const FACE = '';

/**
 * A page that opens its sections in place: opening one starts it at its top
 * with the page holding the focus; leaving it brings back the row that opened
 * it (`data-section-row`) and where the page under it stood. A section may
 * open further ones the same way.
 */
export function useSectionFocus(
  scroller: React.RefObject<HTMLElement | null>,
  section: string | null,
): void {
  const shown = useRef(section);
  const tops = useRef(new Map<string, number>());
  useEffect(() => {
    const pane = scroller.current;
    if (pane === null) {
      return undefined;
    }
    const remember = (): void => {
      tops.current.set(section ?? FACE, pane.scrollTop);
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
    const row = pane.querySelector<HTMLElement>(`[data-section-row="${from}"]`);
    if (section !== null && row === null) {
      pane.scrollTop = 0;
      pane.focus({ preventScroll: true });
      return;
    }
    pane.scrollTop = tops.current.get(section ?? FACE) ?? 0;
    row?.focus({ preventScroll: true });
  }, [scroller, section]);
}
