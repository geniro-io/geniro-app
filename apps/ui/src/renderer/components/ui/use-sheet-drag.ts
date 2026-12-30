import * as React from 'react';

import { useLatestCallback } from '../use-latest-callback';

const SLOP_PX = 6;
const CLOSE_MAX_PX = 160;
const CLOSE_FRACTION = 0.25;
const FLICK_PX_PER_MS = 0.5;
const FLICK_MIN_PX = 24;
const CLICK_GUARD_MS = 400;
export const TEXT_FIELD = 'input, textarea, select, [contenteditable="true"]';
const SCROLLABLE_Y = ['auto', 'scroll'];

interface Sample {
  y: number;
  t: number;
}

interface Drag {
  phase: 'pending' | 'dragging';
  startX: number;
  startY: number;
  target: Element;
  prev: Sample;
  last: Sample;
}

export function useSheetDrag({
  panel,
  scrim,
  enabled,
  onDismiss,
}: {
  panel: React.RefObject<HTMLElement | null>;
  scrim: React.RefObject<HTMLElement | null>;
  enabled: boolean;
  onDismiss: () => void;
}): void {
  const dismiss = useLatestCallback(onDismiss, []);
  React.useEffect(() => {
    const panelEl = panel.current;
    const scrimEl = scrim.current;
    if (!enabled || panelEl === null || scrimEl === null) {
      return;
    }
    return attachSheetDrag(panelEl, scrimEl, dismiss);
  }, [enabled, panel, scrim, dismiss]);
}

function attachSheetDrag(
  panel: HTMLElement,
  scrim: HTMLElement,
  dismiss: () => void,
): () => void {
  let drag: Drag | null = null;
  let clickGuard: (() => void) | null = null;

  function onTransitionEnd(event: TransitionEvent): void {
    if (event.target !== panel || event.propertyName !== 'transform') {
      return;
    }
    panel.removeEventListener('transitionend', onTransitionEnd);
    panel.style.transition = '';
    scrim.style.transition = '';
  }

  function springBack(): void {
    panel.style.transition = 'transform var(--motion-panel) var(--motion-ease)';
    scrim.style.transition = 'opacity var(--motion-panel) var(--motion-ease)';
    panel.style.transform = '';
    scrim.style.opacity = '';
    panel.addEventListener('transitionend', onTransitionEnd);
  }

  function guardNextClick(): void {
    clickGuard?.();
    const timer = window.setTimeout(release, CLICK_GUARD_MS);
    function swallow(event: MouseEvent): void {
      event.preventDefault();
      event.stopPropagation();
      release();
    }
    function release(): void {
      window.clearTimeout(timer);
      panel.removeEventListener('click', swallow, true);
      clickGuard = null;
    }
    panel.addEventListener('click', swallow, true);
    clickGuard = release;
  }

  function endDrag(mayClose: boolean): void {
    const current = drag;
    drag = null;
    if (current?.phase !== 'dragging') {
      return;
    }
    guardNextClick();
    const offset = Math.max(0, current.last.y - current.startY);
    const velocity =
      (current.last.y - current.prev.y) /
      Math.max(current.last.t - current.prev.t, 1);
    const threshold = Math.min(
      panel.offsetHeight * CLOSE_FRACTION,
      CLOSE_MAX_PX,
    );
    const flicked = velocity > FLICK_PX_PER_MS && offset > FLICK_MIN_PX;
    if (mayClose && (offset > threshold || flicked)) {
      panel.style.transition = '';
      dismiss();
      return;
    }
    springBack();
  }

  function onTouchStart(event: TouchEvent): void {
    clickGuard?.();
    if (drag?.phase === 'dragging') {
      springBack();
    }
    drag = null;
    const touch = event.touches[0]!;
    const target = event.target as Element;
    if (event.touches.length !== 1 || target.closest(TEXT_FIELD) !== null) {
      return;
    }
    const start: Sample = { y: touch.clientY, t: performance.now() };
    drag = {
      phase: 'pending',
      startX: touch.clientX,
      startY: touch.clientY,
      target,
      prev: start,
      last: start,
    };
  }

  function onTouchMove(event: TouchEvent): void {
    const current = drag;
    if (current === null) {
      return;
    }
    const touch = event.touches[0]!;
    const dx = touch.clientX - current.startX;
    const dy = touch.clientY - current.startY;
    if (current.phase === 'pending') {
      if (Math.hypot(dx, dy) < SLOP_PX) {
        return;
      }
      if (
        !event.cancelable ||
        Math.abs(dx) > Math.abs(dy) ||
        dy < 0 ||
        scrolledWithin(current.target, panel)
      ) {
        drag = null;
        return;
      }
      current.phase = 'dragging';
      panel.style.transition = 'none';
    }
    event.preventDefault();
    current.prev = current.last;
    current.last = { y: touch.clientY, t: performance.now() };
    const offset = Math.max(0, dy);
    panel.style.transform = `translateY(${offset}px)`;
    scrim.style.opacity = String(1 - Math.min(1, offset / panel.offsetHeight));
  }

  const onTouchEnd = (): void => {
    endDrag(true);
  };
  const onTouchCancel = (): void => {
    endDrag(false);
  };

  panel.addEventListener('touchstart', onTouchStart, { passive: true });
  // React attaches touchmove as passive, where preventDefault is ignored.
  panel.addEventListener('touchmove', onTouchMove, { passive: false });
  panel.addEventListener('touchend', onTouchEnd, { passive: true });
  panel.addEventListener('touchcancel', onTouchCancel, { passive: true });

  return () => {
    panel.removeEventListener('touchstart', onTouchStart);
    panel.removeEventListener('touchmove', onTouchMove);
    panel.removeEventListener('touchend', onTouchEnd);
    panel.removeEventListener('touchcancel', onTouchCancel);
    panel.removeEventListener('transitionend', onTransitionEnd);
    clickGuard?.();
  };
}

/** Whether anything between `from` and `panel` is scrolled away from its top. */
export function scrolledWithin(from: Element, panel: HTMLElement): boolean {
  let el: Element | null = from;
  while (el !== null && el !== panel) {
    if (isScrolledDown(el)) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function isScrolledDown(el: Element): boolean {
  return (
    el.scrollTop > 0 &&
    el.scrollHeight > el.clientHeight + 1 &&
    SCROLLABLE_Y.includes(getComputedStyle(el).overflowY)
  );
}
