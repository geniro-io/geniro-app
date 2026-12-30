import { type RefObject, useEffect, useRef } from 'react';

import { followTail } from '../scroll-to-bottom';
import { createTouchScrollGuard, nextFollowState } from './scroll-follow';

/**
 * Keeps a conversation in a scroll box of its own on its newest row, on the
 * transcript's rule: a scroll up lets go, reaching the bottom takes hold again,
 * and nothing moves under a finger. `followingRef` is the caller's, so a jump
 * can let go of the tail too.
 */
export function useFollowTail(
  scrollerRef: RefObject<HTMLElement | null>,
  followingRef: RefObject<boolean>,
): void {
  const guardRef = useRef(createTouchScrollGuard('onscrollend' in window));
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const guard = guardRef.current;
    let lastTop = scroller.scrollTop;
    const onScroll = (): void => {
      guard.scrolled(Date.now());
      followingRef.current = nextFollowState(
        followingRef.current,
        scroller,
        lastTop,
        true,
      );
      lastTop = scroller.scrollTop;
    };
    const onTouchStart = (): void => guard.touchStart(Date.now());
    const onTouchEnd = (): void => guard.touchEnd(Date.now());
    const onScrollEnd = (): void => guard.scrollEnded();
    const sizes = new ResizeObserver(() => {
      if (followingRef.current && !guard.active(Date.now())) {
        followTail(scroller);
        lastTop = scroller.scrollTop;
      }
    });
    const observe = (): void => {
      sizes.disconnect();
      sizes.observe(scroller);
      for (const child of Array.from(scroller.children)) {
        sizes.observe(child);
      }
    };
    observe();
    const children = new MutationObserver(observe);
    children.observe(scroller, { childList: true });
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.addEventListener('scrollend', onScrollEnd, { passive: true });
    scroller.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { capture: true });
    window.addEventListener('touchcancel', onTouchEnd, { capture: true });
    return () => {
      sizes.disconnect();
      children.disconnect();
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('scrollend', onScrollEnd);
      scroller.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd, { capture: true });
      window.removeEventListener('touchcancel', onTouchEnd, { capture: true });
    };
  }, [scrollerRef, followingRef]);
}
