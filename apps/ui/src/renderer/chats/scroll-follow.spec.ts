import { describe, expect, it } from 'vitest';

import {
  applyFrameGesture,
  createTouchScrollGuard,
  createUpwardScrollIntent,
  frameGestureOf,
  isScrolledToBottom,
  nextFollowState,
  shouldLoadNewer,
  shouldLoadOlder,
  TOUCH_MAX_SILENCE_MS,
  TOUCH_SETTLE_MS,
  UPWARD_INTENT_MS,
} from './scroll-follow';

/** A 400px-tall viewport over 1000px of transcript: 600px of scroll range. */
function scroller(scrollTop: number): {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
} {
  return { scrollTop, scrollHeight: 1000, clientHeight: 400 };
}

describe('isScrolledToBottom', () => {
  it('follows the tail when the viewport is pinned to the bottom', () => {
    expect(isScrolledToBottom(scroller(600))).toBe(true);
  });

  it('does NOT follow when the user has scrolled up to read', () => {
    // The defect this gates: a new item arriving here used to yank the
    // viewport back down mid-read.
    expect(isScrolledToBottom(scroller(0))).toBe(false);
    expect(isScrolledToBottom(scroller(300))).toBe(false);
    expect(isScrolledToBottom(scroller(560))).toBe(false);
  });

  it('tolerates a few pixels of rounding slack, but not a real scroll-up', () => {
    // A smooth scroll can land fractionally short; that must still count as
    // "at the bottom" or the tail unsticks itself after one animation.
    expect(isScrolledToBottom(scroller(599.5))).toBe(true);
    expect(isScrolledToBottom(scroller(577))).toBe(true);
    expect(isScrolledToBottom(scroller(575))).toBe(false);
  });

  it('treats a transcript shorter than its viewport as at the bottom', () => {
    // Nothing to scroll — every new row should still be followed.
    expect(
      isScrolledToBottom({
        scrollTop: 0,
        scrollHeight: 200,
        clientHeight: 400,
      }),
    ).toBe(true);
  });
});

describe('nextFollowState', () => {
  const at = (scrollTop: number, scrollHeight = 1000, clientHeight = 500) => ({
    scrollTop,
    scrollHeight,
    clientHeight,
  });

  it('re-arms the follow as soon as the bottom is reached', () => {
    expect(nextFollowState(false, at(500), 200, false)).toBe(true);
  });

  it('keeps following through the frames of a smooth scroll downwards', () => {
    expect(nextFollowState(true, at(300), 100, false)).toBe(true);
    expect(nextFollowState(true, at(420), 300, false)).toBe(true);
  });

  it('keeps following when content grows without the viewport moving', () => {
    expect(nextFollowState(true, at(400, 2000), 400, false)).toBe(true);
  });

  it('stops following the moment the reader scrolls up', () => {
    expect(nextFollowState(true, at(200), 400, true)).toBe(false);
  });

  it('keeps following when the layout moves the viewport up with no reader input', () => {
    expect(nextFollowState(true, at(468.5, 1000), 500, false)).toBe(true);
  });

  it('stays off once the reader has scrolled up, until they return to the bottom', () => {
    expect(nextFollowState(false, at(300), 300, false)).toBe(false);
    expect(nextFollowState(false, at(360), 300, false)).toBe(false);
    expect(nextFollowState(false, at(500), 460, false)).toBe(true);
  });
});

describe('createUpwardScrollIntent', () => {
  it('counts a wheel turned up, and not one turned down', () => {
    const intent = createUpwardScrollIntent();
    intent.wheel(120, 1_000);
    expect(intent.active(1_000)).toBe(false);
    intent.wheel(-120, 1_000);
    expect(intent.active(1_000)).toBe(true);
    expect(intent.active(1_000 + UPWARD_INTENT_MS - 1)).toBe(true);
    expect(intent.active(1_000 + UPWARD_INTENT_MS)).toBe(false);
  });

  it('counts the upward scrolling keys only', () => {
    const intent = createUpwardScrollIntent();
    intent.key('ArrowDown', false, 1_000);
    intent.key(' ', false, 1_000);
    intent.key('a', false, 1_000);
    expect(intent.active(1_000)).toBe(false);
    for (const [key, shift] of [
      ['ArrowUp', false],
      ['PageUp', false],
      ['Home', false],
      [' ', true],
    ] as const) {
      const fresh = createUpwardScrollIntent();
      fresh.key(key, shift, 1_000);
      expect(fresh.active(1_000)).toBe(true);
    }
  });

  it('holds while a pointer is pressed on the scroller, and briefly after release', () => {
    const intent = createUpwardScrollIntent();
    intent.press();
    expect(intent.active(50_000)).toBe(true);
    intent.release(60_000);
    expect(intent.active(60_000 + UPWARD_INTENT_MS - 1)).toBe(true);
    expect(intent.active(60_000 + UPWARD_INTENT_MS)).toBe(false);
  });

  it('ignores a release with no press on the scroller', () => {
    const intent = createUpwardScrollIntent();
    intent.release(1_000);
    expect(intent.active(1_000)).toBe(false);
  });
});

describe('shouldLoadOlder', () => {
  /** 1000px of scroll range, so the 0.3 threshold sits at scrollTop 300. */
  const at = (scrollTop: number) => ({
    scrollTop,
    scrollHeight: 1400,
    clientHeight: 400,
  });

  it('pages while the reader is scrolling UP through the top of the window', () => {
    expect(shouldLoadOlder(at(250), 400)).toBe(true);
    expect(shouldLoadOlder(at(0), 120)).toBe(true);
  });

  it('pages for a reader who has come to rest up there', () => {
    // Momentum ends and the frames stop; `scrollTop` equals the previous one.
    // Still looking at history, so the next page is still wanted.
    expect(shouldLoadOlder(at(200), 200)).toBe(true);
  });

  it('does not page below the threshold, however the viewport got there', () => {
    expect(shouldLoadOlder(at(301), 900)).toBe(false);
    expect(shouldLoadOlder(at(1000), 1000)).toBe(false);
  });

  // THE regression this function exists for. Pressing "Latest" animates the
  // viewport down, and the early frames of that animation are still inside the
  // threshold — so the pager fired mid-flight and the caller then held the
  // reader's place with a `scrollTop` write, which terminates a smooth scroll.
  // Measured in the running app on a 9,000-item thread: 147,312px of transcript
  // fetched during ONE press, and the animation replaced by a teleport. It did
  // not strand the reader — the press re-arms the follow, so the growth it
  // caused re-followed the tail — so what this guard buys is the fetch and the
  // animation, not the destination.
  it('does not page during the frames of a jump DOWN to the latest message', () => {
    expect(shouldLoadOlder(at(40), 0)).toBe(false);
    expect(shouldLoadOlder(at(180), 40)).toBe(false);
    expect(shouldLoadOlder(at(299), 180)).toBe(false);
  });

  it('does not cascade off the place-holding write that follows a page', () => {
    // Prepending rows pushes the reader down by the height that arrived, and
    // the caller restores it with `scrollTop += `. That emits a `scroll` of its
    // own, moving DOWN — which must not immediately ask for the page after it.
    expect(shouldLoadOlder(at(260), 60)).toBe(false);
  });
});

describe('shouldLoadNewer', () => {
  /** 1000px of scroll range, so the threshold sits at scrollTop 700. */
  const at = (scrollTop: number) => ({
    scrollTop,
    scrollHeight: 1400,
    clientHeight: 400,
  });

  it('pages while the reader is scrolling DOWN through the bottom of the window', () => {
    expect(shouldLoadNewer(at(750), 600)).toBe(true);
    expect(shouldLoadNewer(at(1000), 900)).toBe(true);
  });

  it('pages for a reader who has come to rest down there', () => {
    expect(shouldLoadNewer(at(800), 800)).toBe(true);
  });

  it('does not page above the threshold', () => {
    expect(shouldLoadNewer(at(699), 100)).toBe(false);
  });

  it('does not page while the reader is heading UP, even from the bottom', () => {
    expect(shouldLoadNewer(at(900), 1000)).toBe(false);
  });
});

describe('createTouchScrollGuard', () => {
  it('holds while a finger is down and through the fling that follows', () => {
    const guard = createTouchScrollGuard();
    expect(guard.active(0)).toBe(false);

    guard.touchStart(0);
    expect(guard.active(10)).toBe(true);

    guard.touchEnd(100);
    // Momentum: every scroll event keeps the pause alive.
    guard.scrolled(300);
    expect(guard.active(300 + TOUCH_SETTLE_MS - 1)).toBe(true);
    expect(guard.active(300 + TOUCH_SETTLE_MS)).toBe(false);
  });

  it('lets go of a touch whose END was never heard', () => {
    // A touch that began on a row React replaced keeps that detached node as
    // its target, so its `touchend` reaches no listener in the page.
    const guard = createTouchScrollGuard();
    guard.touchStart(0);

    expect(guard.active(TOUCH_MAX_SILENCE_MS - 1)).toBe(true);
    expect(guard.active(TOUCH_MAX_SILENCE_MS)).toBe(false);
  });

  it('is not paused by a tap that ended outside the transcript', () => {
    // The end is heard on the window, so the tap that opens a chat window, or a
    // press on Send, ends here with no touch begun on the transcript.
    const guard = createTouchScrollGuard();
    guard.touchEnd(100);

    expect(guard.active(101)).toBe(false);
  });

  it('is not paused by a tap outside after a touch whose end went unheard', () => {
    const guard = createTouchScrollGuard();
    guard.touchStart(0);
    guard.touchEnd(TOUCH_MAX_SILENCE_MS + 500);

    expect(guard.active(TOUCH_MAX_SILENCE_MS + 501)).toBe(false);
  });

  it('settles after a touch that began on the transcript', () => {
    const guard = createTouchScrollGuard();
    guard.touchStart(0);
    guard.touchEnd(100);

    expect(guard.active(100 + TOUCH_SETTLE_MS - 1)).toBe(true);
    expect(guard.active(100 + TOUCH_SETTLE_MS)).toBe(false);
  });

  it('is not kept alive by scrolls nobody touched — the follow’s own writes', () => {
    const guard = createTouchScrollGuard();
    guard.scrolled(0);

    expect(guard.active(1)).toBe(false);
  });
});

describe('frame gestures', () => {
  it('reads only the gestures a frame relays', () => {
    expect(frameGestureOf('touch-start')).toBe('touch-start');
    expect(frameGestureOf('touch-end')).toBe('touch-end');
    expect(frameGestureOf('wheel-up')).toBe('wheel-up');
    expect(frameGestureOf('wheel-down')).toBeNull();
    expect(frameGestureOf(undefined)).toBeNull();
  });

  it('holds a touch from inside a frame until it ends and settles', () => {
    const touch = createTouchScrollGuard();
    const upward = createUpwardScrollIntent();

    applyFrameGesture('touch-start', touch, upward, 0);
    expect(touch.active(TOUCH_SETTLE_MS * 4)).toBe(true);

    applyFrameGesture('touch-end', touch, upward, 1000);
    expect(touch.active(1000 + TOUCH_SETTLE_MS - 1)).toBe(true);
    expect(touch.active(1000 + TOUCH_SETTLE_MS)).toBe(false);
    expect(upward.active(1000)).toBe(false);
  });

  it('reads a wheel turned up inside a frame as the reader scrolling up', () => {
    const touch = createTouchScrollGuard();
    const upward = createUpwardScrollIntent();

    applyFrameGesture('wheel-up', touch, upward, 0);

    expect(upward.active(UPWARD_INTENT_MS - 1)).toBe(true);
    expect(upward.active(UPWARD_INTENT_MS)).toBe(false);
    expect(touch.active(0)).toBe(false);
  });
});
