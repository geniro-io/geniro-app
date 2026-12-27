import { type RefObject, useLayoutEffect, useState } from 'react';

/** What moves the panel by the reader's hand; a page's own frame hides these, but not the scroll they make. */
const HANDS = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const;

function placeOf(panel: HTMLElement, key: string): HTMLElement | null {
  const marked = [
    ...panel.querySelectorAll<HTMLElement>('[data-plugin-key]'),
  ].find((each) => each.dataset.pluginKey === key);
  return (
    marked?.closest<HTMLElement>('section, [data-slot="plugin-part-head"]') ??
    null
  );
}

/**
 * Brings the plugin or the part `reveal` names to the top of the panel, and
 * keeps it there while the blocks around it fill with data, until the reader
 * moves the panel. `onRevealed` is told at once.
 */
export function usePluginReveal(
  panelRef: RefObject<HTMLElement | null>,
  reveal: string | null,
  onRevealed: (() => void) | undefined,
): void {
  const [held, setHeld] = useState<{ key: string } | null>(null);
  useLayoutEffect(() => {
    if (reveal !== null) {
      setHeld({ key: reveal });
      onRevealed?.();
    }
  }, [reveal, onRevealed]);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (held === null || panel === null) {
      return undefined;
    }
    const offset = (): number => {
      const place = placeOf(panel, held.key);
      return place === null
        ? 0
        : place.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    };
    let left = panel.scrollTop;
    const align = (): void => {
      panel.scrollTop += offset();
      left = panel.scrollTop;
    };
    const release = (): void => setHeld(null);
    const scrolled = (): void => {
      // The scroll `align` made itself is told late, when the blocks may have grown again.
      if (Math.abs(panel.scrollTop - left) <= 1) {
        return;
      }
      const away = offset();
      const atEnd =
        panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1;
      // Too little under the block yet to bring it to the top.
      const short = away > 0 && atEnd;
      if (Math.abs(away) > 1 && !short) {
        release();
      }
    };
    align();
    const resize =
      typeof ResizeObserver === 'function' ? new ResizeObserver(align) : null;
    for (const part of panel.children) {
      resize?.observe(part);
    }
    for (const hand of HANDS) {
      panel.addEventListener(hand, release, { passive: true });
    }
    panel.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      resize?.disconnect();
      for (const hand of HANDS) {
        panel.removeEventListener(hand, release);
      }
      panel.removeEventListener('scroll', scrolled);
    };
  }, [panelRef, held]);
}
