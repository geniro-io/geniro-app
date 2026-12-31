import { useEffect, useRef, useState } from 'react';

/** How long after its last scroll event a list counts as standing still. */
const SETTLED_MS = 150;
/** How often a height change that waits for the list looks again. */
export const REST_WAIT_MS = 120;

/** Chromium keeps the rows in view where they are by itself; Safari does not. */
function browserKeepsPlace(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('overflow-anchor', 'auto')
  );
}

export interface ListRest {
  /** Neither under a finger nor rolling. */
  still: () => boolean;
  rolling: () => boolean;
}

/** Whether the list is under a finger or still rolling, read off its own events. */
export function useListRest(scroller: () => HTMLElement | null): ListRest {
  const touched = useRef(false);
  const lastMove = useRef(0);
  useEffect(() => {
    const list = scroller();
    if (list === null) {
      return;
    }
    const onScroll = (): void => {
      lastMove.current = Date.now();
    };
    const onTouch = (start: TouchEvent): void => {
      touched.current = true;
      const from = start.target;
      if (from === null) {
        return;
      }
      // Heard where the touch began: a row redrawn under the finger leaves the
      // page, and its touchend never reaches the list.
      const onEnd = (event: Event): void => {
        touched.current = (event as TouchEvent).touches.length > 0;
        lastMove.current = Date.now();
        if (!touched.current) {
          from.removeEventListener('touchend', onEnd);
          from.removeEventListener('touchcancel', onEnd);
        }
      };
      from.addEventListener('touchend', onEnd, { passive: true });
      from.addEventListener('touchcancel', onEnd, { passive: true });
    };
    list.addEventListener('scroll', onScroll, { passive: true });
    list.addEventListener('touchstart', onTouch, { passive: true });
    return () => {
      list.removeEventListener('scroll', onScroll);
      list.removeEventListener('touchstart', onTouch);
    };
  }, [scroller]);
  const [rest] = useState<ListRest>(() => ({
    rolling: () => Date.now() - lastMove.current <= SETTLED_MS,
    still: () => !touched.current && Date.now() - lastMove.current > SETTLED_MS,
  }));
  return rest;
}

/**
 * Runs a `redraw` that shifts what `measure` reads, then scrolls by the shift
 * where the browser does not keep the rows in view by itself.
 */
export function keepPlace(
  list: HTMLElement,
  measure: () => number,
  redraw: () => void,
): void {
  const top = list.scrollTop;
  const before = measure();
  redraw();
  if (!browserKeepsPlace()) {
    list.scrollTop = top + measure() - before;
  }
}
