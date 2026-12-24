import { type RefObject, useEffect, useLayoutEffect, useState } from 'react';

import type { JumpMark } from './use-transcript-jump';

/** How much of a landed row's start has to be readable: about three lines. */
const ROW_START_PX = 72;

/** Whether what floats over the transcript's foot lies on the start of `row`. */
function coversStartOf(row: HTMLElement, float: HTMLElement): boolean {
  const start = row.getBoundingClientRect();
  const over = float.getBoundingClientRect();
  return (
    start.top < over.bottom &&
    start.top + Math.min(start.height, ROW_START_PX) > over.top
  );
}

/**
 * Whether the Latest pill has to give way to the row a jump landed on: a docked
 * card can leave the transcript a strip too short for both. It comes back once
 * there is room, or once the reader has scrolled that row clear of it, and
 * never leaves a transcript that cannot scroll.
 */
export function useLandingClear({
  threadId,
  mark,
  endRef,
  floatsRef,
}: {
  threadId: string | null;
  mark: JumpMark | null;
  /** The sentinel at the transcript's end; its parent is the scroller. */
  endRef: RefObject<HTMLElement | null>;
  floatsRef: RefObject<HTMLElement | null>;
}): boolean {
  const [row, setRow] = useState<HTMLElement | null>(null);
  const [covered, setCovered] = useState(false);
  useEffect(() => setRow(null), [threadId]);
  useLayoutEffect(() => {
    if (mark !== null) {
      setRow(
        [
          ...(endRef.current?.parentElement?.querySelectorAll<HTMLElement>(
            '[data-jump-key]',
          ) ?? []),
        ].find((each) => each.dataset.jumpKey === mark.key) ?? null,
      );
    }
  }, [mark, endRef]);

  const landing = mark !== null;
  useLayoutEffect(() => {
    const scroller = endRef.current?.parentElement;
    const pill = floatsRef.current?.querySelector<HTMLElement>(
      '[data-slot="tail-pill"]',
    );
    if (row === null || !scroller || !pill) {
      setCovered(false);
      return;
    }
    const measure = (): boolean => {
      const covers =
        row.isConnected &&
        scroller.scrollHeight > scroller.clientHeight &&
        coversStartOf(row, pill);
      setCovered(covers);
      return covers;
    };
    const onScroll = (): void => {
      if (!measure() && !landing) {
        setRow(null);
      }
    };
    measure();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    const resized =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    resized?.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      resized?.disconnect();
    };
  }, [row, landing, endRef, floatsRef]);
  return covered;
}
