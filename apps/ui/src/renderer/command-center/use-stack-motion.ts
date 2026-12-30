import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { playFrames } from '../components/play-frames';
import { useLatestCallback } from '../components/use-latest-callback';
import { prefersReducedMotion } from '../components/use-prefers-reduced-motion';
import { MOVE_MS } from './stack-card-motion';

/** How long after its last scroll event a list counts as standing still. */
const SETTLED_MS = 150;
/** How often a height change that waits for the list looks again. */
const WAIT_MS = 120;

/** Chromium keeps the rows in view where they are by itself; Safari does not. */
function browserKeepsPlace(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('overflow-anchor', 'auto')
  );
}

/** Whether the list is under a finger or still rolling, read off its own events. */
function useScrollerRest(scroller: () => HTMLElement | null): {
  still: () => boolean;
  rolling: () => boolean;
} {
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
  const [rest] = useState(() => ({
    rolling: () => Date.now() - lastMove.current <= SETTLED_MS,
    still: () => !touched.current && Date.now() - lastMove.current > SETTLED_MS,
  }));
  return rest;
}

/** Stops a list that still rolls: while it does, Safari drops a scroll correction. */
async function haltScroll(list: HTMLElement): Promise<void> {
  const frames = (): Promise<void> =>
    new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  list.style.overflowY = 'hidden';
  await frames();
  list.style.overflowY = '';
  await frames();
}

/**
 * What the stack draws, held back from `wanted` while a change of its height
 * would move the rows under a finger. A new height is drawn once the list
 * stands: at its start the rows slide once, and with the stack scrolled away
 * they stay where they are. The manager's row at its head never moves but with
 * the list. Hiding and showing take the visible part of the card alone.
 */
export function useStackMotion<T>({
  wanted,
  heightOf,
  filter,
  hidden,
  root,
}: {
  wanted: T;
  /** Two values that draw at one height answer the same. */
  heightOf: (value: T) => string;
  /** A change of it replaces the whole list, so nothing is held back. */
  filter: string;
  hidden: boolean;
  /** The stack's own place, first in the scrolling list. */
  root: React.RefObject<HTMLElement | null>;
}): { drawn: T; shown: boolean } {
  const [drawn, setDrawn] = useState(wanted);
  const [shown, setShown] = useState(!hidden);
  const [drawnFilter, setDrawnFilter] = useState(filter);
  if (drawnFilter !== filter) {
    setDrawnFilter(filter);
    setDrawn(() => wanted);
  } else if (
    drawn !== wanted &&
    (heightOf(drawn) === heightOf(wanted) || !shown)
  ) {
    setDrawn(() => wanted);
  }

  const scroller = useLatestCallback(
    (): HTMLElement | null => root.current?.parentElement ?? null,
    [],
  );
  const { still, rolling } = useScrollerRest(scroller);

  /** Lays the list out once by `change`, then plays the way its sections moved. */
  const slide = (change: () => void): void => {
    const list = scroller();
    if (list === null || prefersReducedMotion()) {
      change();
      return;
    }
    const topOf = (row: Element | undefined): number =>
      row?.getBoundingClientRect().top ?? 0;
    const play = (rows: readonly Element[], moved: number): void => {
      if (Math.abs(moved) < 0.5) {
        return;
      }
      for (const row of rows) {
        void playFrames(
          row,
          [{ transform: `translateY(${moved}px)` }, { transform: 'none' }],
          { duration: MOVE_MS },
        );
      }
    };
    const [own, ...rest] = list.children;
    const rows = rest.filter(
      (row) => !(row instanceof HTMLElement && row.dataset.pinned === ''),
    );
    const before = [own, rows[0]].map(topOf);
    change();
    const [head, below] = [own, rows[0]].map(
      (row, at) => before[at]! - topOf(row),
    );
    play(own === undefined ? [] : [own], head!);
    play(rows, below!);
  };

  const held = drawn !== wanted;
  const latest = useRef(wanted);
  latest.current = wanted;
  useEffect(() => {
    if (!held) {
      return;
    }
    const apply = (): boolean => {
      const list = scroller();
      const own = root.current;
      if (list === null || own === null) {
        setDrawn(() => latest.current);
        return true;
      }
      const top = list.scrollTop;
      const away =
        own.getBoundingClientRect().bottom <= list.getBoundingClientRect().top;
      if (!still() || (top > 0 && !away)) {
        return false;
      }
      const redraw = (): void =>
        flushSync(() => setDrawn(() => latest.current));
      if (top <= 0) {
        slide(redraw);
        return true;
      }
      const height = own.offsetHeight;
      redraw();
      if (!browserKeepsPlace()) {
        list.scrollTop = top + own.offsetHeight - height;
      }
      return true;
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = (): void => {
      if (!apply()) {
        timer = setTimeout(attempt, WAIT_MS);
      }
    };
    timer = setTimeout(attempt, 0);
    return () => clearTimeout(timer);
  }, [held, wanted, scroller, still]);

  const target = useRef(hidden);
  target.current = hidden;
  const halting = useRef(false);
  const turn = useLatestCallback((): void => {
    const list = scroller();
    const own = root.current;
    const show = !target.current;
    if (show === shown) {
      return;
    }
    if (list === null || own === null) {
      setShown(show);
      return;
    }
    const top = list.scrollTop;
    const height = own.offsetHeight;
    if (!show) {
      slide(() => {
        flushSync(() => setShown(false));
        list.scrollTop = Math.max(0, top - (height - own.offsetHeight));
      });
      return;
    }
    if (top <= 0) {
      slide(() => flushSync(() => setShown(true)));
      return;
    }
    flushSync(() => setShown(true));
    list.scrollTop = top + own.offsetHeight - height;
    list.scrollTo?.({
      top: 0,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, []);
  useLayoutEffect(() => {
    if (halting.current) {
      return;
    }
    const list = scroller();
    if (list === null || !rolling()) {
      // Out of React's own commit, which cannot be laid out again from inside.
      queueMicrotask(turn);
      return;
    }
    halting.current = true;
    void haltScroll(list).then(() => {
      halting.current = false;
      turn();
    });
  }, [hidden, scroller, rolling, turn]);

  return { drawn, shown };
}
