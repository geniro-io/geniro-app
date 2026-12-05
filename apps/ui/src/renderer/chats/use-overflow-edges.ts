import { type RefObject, useLayoutEffect } from 'react';

/**
 * Marks the ends of a sideways-scrolling row that hide content (`data-overflow-start`,
 * `data-overflow-end`), and how much of a child each end cuts (`--shelf-clip-start`,
 * `--shelf-clip-end`), so the row's mask can hide that piece whole instead of showing
 * a sliced chip. Read from the row's own geometry on scroll, on resize and when its
 * children change; nothing is held in state.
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
      const box = row.getBoundingClientRect();
      // Rects are viewport pixels; the mask reads the row's own, which differ under a CSS zoom.
      const scale = row.offsetWidth > 0 ? box.width / row.offsetWidth : 1;
      let clipStart = 0;
      let clipEnd = 0;
      for (const child of row.children) {
        const rect = child.getBoundingClientRect();
        if (rect.width === 0) {
          continue;
        }
        if (rect.left < box.left - 0.5 && rect.right > box.left + 0.5) {
          clipStart = Math.max(clipStart, rect.right - box.left);
        }
        if (rect.right > box.right + 0.5 && rect.left < box.right - 0.5) {
          clipEnd = Math.max(clipEnd, box.right - rect.left);
        }
      }
      row.style.setProperty('--shelf-clip-start', `${clipStart / scale}px`);
      row.style.setProperty('--shelf-clip-end', `${clipEnd / scale}px`);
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
