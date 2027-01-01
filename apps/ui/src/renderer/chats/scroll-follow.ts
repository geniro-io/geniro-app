/**
 * How close to the bottom still counts as "following the tail".
 *
 * Not zero: a smooth scroll can land a fraction of a pixel short, and browsers
 * round `scrollTop` differently under zoom or a fractional device-pixel ratio.
 * A few pixels of slack keeps the tail sticky without ever capturing a user who
 * genuinely scrolled up to read something.
 */
const AT_BOTTOM_SLACK_PX = 24;

/**
 * Whether a scroll container is close enough to its bottom to auto-follow.
 *
 * The transcript scrolls to the newest row only when this holds. Anywhere else
 * the user is reading, and yanking them back down is the defect — suppression
 * is silent, with no "jump to latest" affordance by design.
 *
 * Structurally typed rather than taking an `HTMLElement`, so the arithmetic can
 * be driven directly in a test: jsdom computes no layout, and every one of
 * these three properties reads 0 there.
 */
export function isScrolledToBottom(scroller: {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}): boolean {
  const distance =
    scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  return distance <= AT_BOTTOM_SLACK_PX;
}

/**
 * Whether the transcript should still be following its tail after a scroll.
 *
 * Reading `isScrolledToBottom` alone at scroll time is not enough, and the two
 * cases it gets wrong are exactly the ones that broke the tail:
 *
 * - **A smooth programmatic scroll fires `scroll` all the way down.** Every
 *   intermediate frame is "not at the bottom", so following would switch itself
 *   off during the very animation that was taking us there.
 * - **Content that grows pushes the bottom away without moving `scrollTop`.**
 *   A thinking block expanding after render leaves the reader where they were
 *   while the distance to the bottom jumps — again "not at the bottom", through
 *   no act of the user.
 *
 * So only a scroll that moved the viewport UP stops the follow, and only when
 * the reader moved it (`readerScrollingUp`, see {@link createUpwardScrollIntent}):
 * the browser moves `scrollTop` up on its own whenever it clamps an offset past
 * a shrunken bottom, and a clamp whose `scroll` event is delivered after the
 * content has grown back reads exactly like the reader leaving. Reaching the
 * bottom re-arms it, and anything else leaves the decision as it was.
 */
export function nextFollowState(
  following: boolean,
  scroller: { scrollTop: number; scrollHeight: number; clientHeight: number },
  previousScrollTop: number,
  readerScrollingUp: boolean,
): boolean {
  if (isScrolledToBottom(scroller)) {
    return true;
  }
  if (scroller.scrollTop < previousScrollTop && readerScrollingUp) {
    return false;
  }
  return following;
}

/** How long after the reader's last upward input a scroll up is still theirs. */
export const UPWARD_INTENT_MS = 400;

const UPWARD_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);

/**
 * Whether the READER is moving the transcript up right now: a wheel turned up,
 * an upward scrolling key, a finger, or a pointer held on the scroller (its
 * scrollbar, or a selection dragged past its top edge). Anything else that
 * moves `scrollTop` up is the layout, and must not stop the tail.
 */
export function createUpwardScrollIntent(): {
  wheel(deltaY: number, now: number): void;
  key(key: string, shiftKey: boolean, now: number): void;
  press(): void;
  release(now: number): void;
  active(now: number): boolean;
} {
  let until = 0;
  let pressed = false;
  const extend = (now: number): void => {
    until = Math.max(until, now + UPWARD_INTENT_MS);
  };
  return {
    wheel(deltaY: number, now: number): void {
      if (deltaY < 0) {
        extend(now);
      }
    },
    key(key: string, shiftKey: boolean, now: number): void {
      if (UPWARD_KEYS.has(key) || (key === ' ' && shiftKey)) {
        extend(now);
      }
    },
    press(): void {
      pressed = true;
    },
    release(now: number): void {
      if (pressed) {
        pressed = false;
        extend(now);
      }
    },
    active(now: number): boolean {
      return pressed || now < until;
    },
  };
}

/**
 * How far up the loaded window a reader has to be before the page BEFORE it is
 * fetched — 0.3 of the scrollable range, i.e. 70% of the way to the top.
 *
 * REPORTED as "где-то на 70% подгружать все остальные сообщения". A fraction
 * rather than a pixel distance: the window is a thousand rows whose heights
 * range from a one-line tool row to a screenful of diff, so the same pixel
 * budget is half a screen on one thread and thirty on another.
 */
const OLDER_PAGE_AT = 0.3;

/**
 * Whether this scroll should fetch the page of history before the loaded one.
 *
 * Being high up the window is NOT sufficient, and the missing half is a
 * direction: history is paged in because the reader went LOOKING for it, and a
 * viewport travelling toward the newest message is doing the exact opposite.
 *
 * Position alone made pressing "Latest" pay for history nobody asked for.
 * {@link jumpToBottom} animates, so a press from inside the zone below fires
 * `scroll` for every frame of the journey down, and the early frames are still
 * under the threshold — so the pager fired mid-flight, and the caller then held
 * the reader's place with `scroller.scrollTop += …`, a write that TERMINATES a
 * smooth scroll.
 *
 * MEASURED in the running app against a 9,000-item thread, one press: 147,312px
 * of transcript — two full pages, ~2,000 items off the daemon — loaded during a
 * single animation, and the scroll stopped being a scroll (the guarded build
 * animates 93k → 28k → 9k → 1.7k → 0 over about a second; the unguarded one
 * reports 0 at the first sample, having teleported).
 *
 * What it did NOT do is strand the reader, and that is worth writing down
 * because it is the obvious thing to assume: the press sets `following` back on
 * (see the caller), so the growth it triggers re-follows the tail and the
 * viewport still ends at the bottom. The cost is the fetch and the animation,
 * not the destination — this guard is not what fixes a "Latest" that appears to
 * do nothing. Losing the tail to a SHRINKING viewport is that bug, and it lives
 * in the ResizeObserver's watch set rather than here.
 *
 * Direction is taken from the same signal {@link nextFollowState} reads, so the
 * two cannot disagree about which way the viewport went. It also settles the
 * cascade for free: the place-holding write itself moves `scrollTop` DOWN, so
 * the `scroll` it emits can no longer ask for the next page in turn.
 */
export function shouldLoadOlder(
  scroller: { scrollTop: number; scrollHeight: number; clientHeight: number },
  previousScrollTop: number,
): boolean {
  if (scroller.scrollTop > previousScrollTop) {
    return false;
  }
  return (
    scroller.scrollTop <=
    (scroller.scrollHeight - scroller.clientHeight) * OLDER_PAGE_AT
  );
}

/**
 * Should a scroll ask for the page AFTER the newest item held?
 *
 * {@link shouldLoadOlder} pointed the other way, with the same two halves: the
 * reader is most of the way DOWN and still heading down. It is only ever asked
 * while the transcript is a window from the middle of the conversation (a jump
 * from the timeline or a search hit) — at the tail, newer rows arrive live.
 */
export function shouldLoadNewer(
  scroller: { scrollTop: number; scrollHeight: number; clientHeight: number },
  previousScrollTop: number,
): boolean {
  if (scroller.scrollTop < previousScrollTop) {
    return false;
  }
  return (
    scroller.scrollTop >=
    (scroller.scrollHeight - scroller.clientHeight) * (1 - OLDER_PAGE_AT)
  );
}

/**
 * How long after the last touch-driven scroll the tail follow stays PAUSED.
 * iOS keeps emitting `scroll` events through a momentum fling, and each one
 * extends the pause, so this only has to cover the gap between two of them.
 */
export const TOUCH_SETTLE_MS = 250;

/**
 * Whether a FINGER owns the transcript's scroll position right now.
 *
 * The follow logic is built for a wheel, where every movement is a `scroll`
 * event the moment it happens. A touch is not like that: a drag that starts
 * near the tail moves less than the at-bottom slack for its first few frames,
 * so the follow would stay engaged, and every streamed token and every resize
 * would call `followTail` and yank the view back to the bottom UNDER THE
 * FINGER — and a momentum fling is cut dead by any `scrollTop` write. While
 * this reads true the tail is not followed at all; the follow decision itself
 * is still the scroll listener's, and resumes the moment the finger and the
 * fling are done.
 */
export function createTouchScrollGuard(hearsScrollEnd = false): {
  touchStart(now: number): void;
  touchEnd(now: number): void;
  scrolled(now: number): void;
  scrollEnded(): void;
  active(now: number): boolean;
} {
  // When the current touch last showed signs of life, or null when no finger is
  // down. A TIME rather than a flag, because a touch's end can go unheard: one
  // that began on a row React then replaced keeps that detached node as its
  // target, and an event on a detached node reaches no listener in the page. A
  // flag would then hold the follow off until the next touch; this lapses.
  let touchedAt: number | null = null;
  let settleUntil = 0;
  // iOS reports no touch for a finger that catches a moving list: only `scrollend` tells that the gesture is over.
  let scrolling = false;
  const touching = (now: number): boolean =>
    touchedAt !== null && now - touchedAt < TOUCH_MAX_SILENCE_MS;
  return {
    touchStart(now: number): void {
      touchedAt = now;
    },
    touchEnd(now: number): void {
      // The end is heard on the window, so a tap anywhere else ends here too;
      // only a touch that began on the transcript may pause the follow.
      const live = touching(now);
      touchedAt = null;
      if (live) {
        settleUntil = now + TOUCH_SETTLE_MS;
      }
    },
    scrolled(now: number): void {
      // Only a scroll the FINGER started extends the pause — a scroll this app
      // wrote itself (following the tail) would otherwise keep it alive forever.
      if (touching(now)) {
        touchedAt = now;
      } else if (!scrolling && now >= settleUntil) {
        return;
      }
      settleUntil = now + TOUCH_SETTLE_MS;
      scrolling = hearsScrollEnd;
    },
    scrollEnded(): void {
      scrolling = false;
    },
    active(now: number): boolean {
      return scrolling || touching(now) || now < settleUntil;
    },
  };
}

/**
 * How long a finger may be down with NO scroll before the guard stops trusting
 * it — the backstop for a touch whose end was never heard. A finger resting
 * still on the screen for this long is not scrolling anything.
 */
export const TOUCH_MAX_SILENCE_MS = 4_000;

/**
 * A scroll gesture made inside an embedded page, whose touch and wheel events
 * never reach this document: an artifact frame re-announces each one as this
 * bubbling event on its `<iframe>`, so the transcript holding it hears it.
 */
export const FRAME_GESTURE_EVENT = 'geniro-frame-gesture';

const FRAME_GESTURES = ['touch-start', 'touch-end', 'wheel-up'] as const;

export type FrameGesture = (typeof FRAME_GESTURES)[number];

export function frameGestureOf(value: unknown): FrameGesture | null {
  return FRAME_GESTURES.find((gesture) => gesture === value) ?? null;
}

/** Says a scroll up about to be made from `from` is the reader's own, so a transcript following its tail lets go. */
export function announceScrollUp(from: Element): void {
  from.dispatchEvent(
    new CustomEvent<FrameGesture>(FRAME_GESTURE_EVENT, {
      bubbles: true,
      detail: 'wheel-up',
    }),
  );
}

export function applyFrameGesture(
  gesture: FrameGesture,
  touch: ReturnType<typeof createTouchScrollGuard>,
  upward: ReturnType<typeof createUpwardScrollIntent>,
  now: number,
): void {
  if (gesture === 'touch-start') {
    touch.touchStart(now);
  } else if (gesture === 'touch-end') {
    touch.touchEnd(now);
  } else {
    upward.wheel(-1, now);
  }
}
