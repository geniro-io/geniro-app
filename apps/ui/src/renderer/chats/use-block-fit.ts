import { type RefObject, useLayoutEffect, useState } from 'react';

/**
 * How a block of the transcript is laid out for the room its column gives it:
 * `roomy` is the wide layout, `compact` the phone's, and `tight` the phone's
 * with its figures free to wrap, for a column narrower than any phone.
 */
export type BlockFit = 'roomy' | 'compact' | 'tight';

/**
 * Under this a block draws the phone's layout whatever the window is: a thread
 * column squeezed by an open side panel (the thread gives up width to a lone
 * inspector) is as narrow as a phone's.
 */
export const COMPACT_BLOCK_BELOW_PX = 480;

/** Under this even the phone's layout has no room for a call row's figures on one line. */
export const TIGHT_BLOCK_BELOW_PX = 320;

export function blockFitOf(width: number): BlockFit {
  if (width < TIGHT_BLOCK_BELOW_PX) {
    return 'tight';
  }
  return width < COMPACT_BLOCK_BELOW_PX ? 'compact' : 'roomy';
}

/**
 * The fit of the element's own width, read before the first paint and again a
 * frame after the width changes, never inside the observer's own callback: the
 * layout it switches resizes boxes other observers watch higher up the page,
 * which the browser reports as an uncaught "ResizeObserver loop". A block that
 * is not laid out (width 0, on a screen kept mounted but hidden) keeps its fit,
 * so it is not drawn tight for a frame when the screen comes back. Always
 * `roomy` while `enabled` is false.
 */
export function useBlockFit(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
): BlockFit {
  const [fit, setFit] = useState<BlockFit>('roomy');
  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || element === null) {
      setFit('roomy');
      return;
    }
    const read = (): void => {
      const width = element.clientWidth;
      if (width > 0) {
        setFit(blockFitOf(width));
      }
    };
    read();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref, enabled]);
  return fit;
}
