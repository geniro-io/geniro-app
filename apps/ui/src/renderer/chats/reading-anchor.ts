/**
 * Keep the reader's place while older history is prepended above it.
 *
 * The transcript sets `overflow-anchor: none`, so nothing but this code holds
 * a reader still when rows land ABOVE the viewport. It anchors on a ROW rather
 * than on the scroller's total height, because the total also grows BELOW the
 * viewport — a streaming reply, a new item — and a height-delta correction adds
 * that growth to `scrollTop` too, overshooting the reader downward. A row's
 * offset inside the scroll content moves only when something above it changes
 * size, and it is independent of `scrollTop`, so a reader scrolling during the
 * hold is never fought: only the layout's movement is paid back.
 *
 * The anchor is the first row that STARTS inside the viewport, not the first
 * one visible, and the INNERMOST one (a jump anchor holding no other): the
 * topmost loaded entry is the one an older page grows into (a tool group or
 * turn block gains the rows before it), so its own top does not move while
 * everything the reader was looking at inside it does, and it remounts under a
 * new key. Its rows keep their jump keys, which is how a remounted anchor is
 * found again.
 *
 * The hold starts BEFORE the page is requested (the loading row itself swaps
 * in above the reader) and lasts until the layout has stopped moving, not for a
 * fixed number of frames — markdown images and artifact frames settle long
 * after React commits the page. There is ONE hold per scroller: a second load
 * joins it, since two holds would each pay back the same shift.
 *
 * While a finger or a fling owns the scroll (`gestureOwnsScroll`), `scrollTop`
 * is not written: mobile WebKit ignores the write under a dragging finger,
 * stops a fling dead on it (iOS 26 and earlier), and from Safari 27 lets the
 * fling carry on past it. The content is lifted instead, by a negative top
 * margin on the scroller's first child, so the reader sees nothing move; once
 * the gesture has let go the lift is taken off and paid back as one
 * `scrollTop` write in the same frame. The hold outlives its settle and its cap
 * while a lift stands.
 */

import { cssZoomOf } from '../components/ui/css-zoom';
import { placedBoxOf } from './offscreen-rows';
import { TRANSCRIPT_BLOCK } from './transcript-row';

/** A row that has not moved for this long after the page landed has settled. */
export const READING_ANCHOR_SETTLE_MS = 600;
/** The hold never outlives this after its last release, however much moves. */
export const READING_ANCHOR_MAX_MS = 5_000;

/** Rows that are chrome around the transcript rather than a place to read. */
const NOT_A_ROW =
  '[data-slot="older-messages"], [data-slot="thread-loading"], [data-slot="new-messages-divider"], [data-slot="new-messages-flat"]';
const KEY_ATTRIBUTE = 'data-jump-key';
const JUMP_ANCHOR = `[${KEY_ATTRIBUTE}]`;

export interface ReadingAnchorClock {
  frame: (callback: () => void) => void;
  now: () => number;
}

const DEFAULT_CLOCK: ReadingAnchorClock = {
  frame: (callback) => {
    requestAnimationFrame(callback);
  },
  now: () => performance.now(),
};

interface Hold {
  anchor: HTMLElement | null;
  key: string | null;
  last: number;
  holders: number;
  releasedAt: number | null;
  lastShiftAt: number;
  lift: number;
  liftHost: HTMLElement | null;
  gestureOwnsScroll: () => boolean;
  paidSinceRelease: boolean;
}

const NO_GESTURE = (): boolean => false;

const active = new WeakMap<HTMLElement, Hold>();
const restored = new WeakMap<HTMLElement, number>();

function rows(scroller: HTMLElement): HTMLElement[] {
  const view = scroller.getBoundingClientRect();
  return Array.from(scroller.children)
    .flatMap((child) => {
      if (!child.matches(TRANSCRIPT_BLOCK)) {
        return [child];
      }
      const { top, bottom } = child.getBoundingClientRect();
      return top < view.bottom && bottom > view.top
        ? Array.from(child.children)
        : [child];
    })
    .filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && !child.matches(NOT_A_ROW),
    );
}

/**
 * The drawn jump anchors inside `row` that hold no other, with their rects —
 * a row inside a closed fold draws no box and is passed over.
 */
function innermostAnchors(
  row: HTMLElement,
): { element: HTMLElement; rect: DOMRect }[] {
  return Array.from(row.querySelectorAll<HTMLElement>(JUMP_ANCHOR))
    .filter(
      (element) =>
        element.querySelector(JUMP_ANCHOR) === null &&
        placedBoxOf(element) === element,
    )
    .map((element) => ({ element, rect: element.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom > rect.top);
}

/**
 * The first row that starts in view, else the first one reaching into it —
 * looking inside every row in view for its innermost anchors, and passing over
 * the TOPMOST loaded one whenever another starts in view, since that is the
 * row an older page merges into and remounts under a new key.
 */
function pickAnchor(scroller: HTMLElement): HTMLElement | null {
  const { top, bottom } = scroller.getBoundingClientRect();
  const all = rows(scroller);
  let reaching: HTMLElement | null = null;
  let first: HTMLElement | null = null;
  for (const row of all) {
    const rect = row.getBoundingClientRect();
    const inner =
      rect.top < bottom && rect.bottom > top ? innermostAnchors(row) : [];
    const candidates = inner.length > 0 ? inner : [{ element: row, rect }];
    for (const [index, candidate] of candidates.entries()) {
      if (candidate.rect.top >= top && candidate.rect.top < bottom) {
        if (row !== all[0] || index > 0) {
          return candidate.element;
        }
        first ??= candidate.element;
        continue;
      }
      if (reaching === null && candidate.rect.bottom > top) {
        reaching = candidate.element;
      }
    }
  }
  return first ?? reaching;
}

function anchorByKey(scroller: HTMLElement, key: string): HTMLElement | null {
  return (
    Array.from(scroller.querySelectorAll<HTMLElement>(JUMP_ANCHOR)).find(
      (element) => element.getAttribute(KEY_ATTRIBUTE) === key,
    ) ?? null
  );
}

/** Where `row` sits inside the scroll CONTENT — unmoved by scrolling. */
function contentOffset(scroller: HTMLElement, row: HTMLElement): number {
  return (
    (row.getBoundingClientRect().top - scroller.getBoundingClientRect().top) /
      cssZoomOf(scroller) +
    scroller.scrollTop
  );
}

function liftContent(scroller: HTMLElement, hold: Hold, by: number): void {
  const first =
    scroller.firstElementChild instanceof HTMLElement
      ? scroller.firstElementChild
      : null;
  if (hold.liftHost !== null && (by === 0 || hold.liftHost !== first)) {
    hold.liftHost.style.marginTop = '';
    hold.liftHost = null;
  }
  hold.lift = by;
  if (by !== 0 && first !== null) {
    first.style.marginTop = `${-by}px`;
    hold.liftHost = first;
  }
}

function anchorOn(
  scroller: HTMLElement,
  hold: Hold,
  row: HTMLElement | null,
): void {
  hold.anchor = row;
  hold.key = row?.getAttribute(KEY_ATTRIBUTE) ?? null;
  hold.last = row === null ? 0 : contentOffset(scroller, row);
}

/** The row the reader is looking at, and where it stands in the view. */
export interface ReadingPlace {
  element: HTMLElement;
  key: string | null;
  top: number;
}

/** Where `row` stands in the scroller's view — what a clamp of `scrollTop` moves with the content. */
function viewTop(scroller: HTMLElement, row: HTMLElement): number {
  return (
    (row.getBoundingClientRect().top - scroller.getBoundingClientRect().top) /
    cssZoomOf(scroller)
  );
}

export function readReadingPlace(scroller: HTMLElement): ReadingPlace | null {
  const anchor = pickAnchor(scroller);
  return anchor === null
    ? null
    : {
        element: anchor,
        key: anchor.getAttribute(KEY_ATTRIBUTE),
        top: viewTop(scroller, anchor),
      };
}

/**
 * Moves `scrollTop` by what the layout moved the place's row by in the view,
 * so the text under the reader stays where it was. A reader at the bottom whose
 * content shrank above them was already held by the browser's own clamp of
 * `scrollTop` and is moved by nothing. False when the row is gone.
 */
export function restoreReadingPlace(
  scroller: HTMLElement,
  place: ReadingPlace,
): boolean {
  const anchor = place.element.isConnected
    ? place.element
    : place.key === null
      ? null
      : anchorByKey(scroller, place.key);
  if (anchor === null) {
    return false;
  }
  const shift = viewTop(scroller, anchor) - place.top;
  if (shift !== 0) {
    scroller.scrollTop += shift;
    restored.set(scroller, (restored.get(scroller) ?? 0) + shift);
    // Told to the observers of the frame that draws it, and to no later one.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => restored.delete(scroller)),
    );
  }
  return true;
}

/** What {@link restoreReadingPlace} paid back in the frame being drawn, answered once. */
export function takeRestoredShift(scroller: HTMLElement): number {
  const shift = restored.get(scroller) ?? 0;
  restored.delete(scroller);
  return shift;
}

/**
 * Pays back a shift the layout already made above the reader. While a hold is
 * out it pays every shift itself, so this one is left to it.
 */
export function payBackShift(
  scroller: HTMLElement,
  by: number,
  gestureOwnsScroll: () => boolean = NO_GESTURE,
  clock: ReadingAnchorClock = DEFAULT_CLOCK,
): void {
  if (active.has(scroller)) {
    return;
  }
  if (!gestureOwnsScroll()) {
    scroller.scrollTop += by;
    return;
  }
  const { release } = holdReadingPlace(scroller, clock, gestureOwnsScroll);
  const hold = active.get(scroller)!;
  hold.last -= by;
  liftContent(scroller, hold, by);
  release();
}

export function awaitsOlderRows(scroller: HTMLElement): boolean {
  return active.get(scroller)?.paidSinceRelease === false;
}

/**
 * Start (or join) holding the reader's place; call `release` once the page has
 * landed or failed to. The hold ends by itself once every holder has released
 * and the anchor has stopped moving.
 */
export function holdReadingPlace(
  scroller: HTMLElement,
  clock: ReadingAnchorClock = DEFAULT_CLOCK,
  gestureOwnsScroll: () => boolean = NO_GESTURE,
): { release: () => void } {
  const existing = active.get(scroller);
  const hold: Hold = existing ?? {
    anchor: null,
    key: null,
    last: 0,
    holders: 0,
    releasedAt: null,
    lastShiftAt: clock.now(),
    lift: 0,
    liftHost: null,
    gestureOwnsScroll,
    paidSinceRelease: false,
  };
  hold.holders += 1;
  hold.releasedAt = null;
  hold.paidSinceRelease = false;
  let released = false;
  const handle = {
    release: (): void => {
      if (released) {
        return;
      }
      released = true;
      hold.holders -= 1;
      if (hold.holders === 0) {
        hold.releasedAt = clock.now();
        hold.lastShiftAt = hold.releasedAt;
      }
    },
  };
  if (existing !== undefined) {
    return handle;
  }
  active.set(scroller, hold);
  anchorOn(scroller, hold, pickAnchor(scroller));

  const tick = (): void => {
    if (!scroller.isConnected) {
      active.delete(scroller);
      return;
    }
    if (hold.anchor !== null && !hold.anchor.isConnected && hold.key !== null) {
      // Remounted under the same key: the replacement stands where the old
      // row would have, so the shift is still owed.
      hold.anchor = anchorByKey(scroller, hold.key);
    }
    if (hold.lift !== 0 && hold.liftHost !== scroller.firstElementChild) {
      liftContent(scroller, hold, hold.lift);
    }
    if (hold.anchor === null || !hold.anchor.isConnected) {
      anchorOn(scroller, hold, pickAnchor(scroller));
    } else {
      const shift =
        contentOffset(scroller, hold.anchor) + hold.lift - hold.last;
      if (Math.abs(shift) < 0.5) {
        liftContent(scroller, hold, 0);
        hold.last = contentOffset(scroller, hold.anchor);
      } else if (hold.gestureOwnsScroll()) {
        hold.paidSinceRelease = hold.holders === 0;
        if (Math.abs(shift - hold.lift) >= 0.5) {
          liftContent(scroller, hold, shift);
          hold.lastShiftAt = clock.now();
        }
      } else {
        hold.paidSinceRelease = hold.holders === 0;
        liftContent(scroller, hold, 0);
        scroller.scrollTop += shift;
        hold.last = contentOffset(scroller, hold.anchor);
        hold.lastShiftAt = clock.now();
      }
    }
    const at = clock.now();
    if (
      hold.releasedAt !== null &&
      hold.lift === 0 &&
      (at - hold.lastShiftAt >= READING_ANCHOR_SETTLE_MS ||
        at - hold.releasedAt >= READING_ANCHOR_MAX_MS)
    ) {
      active.delete(scroller);
      return;
    }
    clock.frame(tick);
  };
  clock.frame(tick);
  return handle;
}
