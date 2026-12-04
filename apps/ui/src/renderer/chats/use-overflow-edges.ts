import { type RefObject, useLayoutEffect } from 'react';

/**
 * Marks the ends of a sideways-scrolling row that hide content (`data-overflow-start`,
 * `data-overflow-end`). Read from the row's own geometry on scroll, on resize and when
 * its children change; nothing is held in state.
 */
export function useOverflowEdges(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const row = ref.current;
    if (row === null) {
      return undefined;
    }
    const measure = (): void => {
      row.toggleAttribute('data-overflow-start', row.scrollLeft > 0.5);
      row.toggleAttribute(
        'data-overflow-end',
        row.scrollWidth - row.clientWidth - row.scrollLeft > 0.5,
      );
    };
    const resize =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => measure())
        : null;
    const watchChildren = (): void => {
      if (resize === null) {
        return;
      }
      resize.observe(row);
      for (const child of row.children) {
        resize.observe(child);
      }
    };
    const mutations = new MutationObserver(() => {
      watchChildren();
      measure();
    });
    watchChildren();
    measure();
    row.addEventListener('scroll', measure, { passive: true });
    mutations.observe(row, { childList: true });
    return () => {
      row.removeEventListener('scroll', measure);
      mutations.disconnect();
      resize?.disconnect();
    };
  }, [ref]);
}
