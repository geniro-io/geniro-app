import { cssZoomOf } from '../components/ui/css-zoom';
import { payBackShift, takeRestoredShift } from './reading-anchor';

/** How long after a press the row it was on is the one that stands still. */
const PRESS_HOLDS_MS = 1_000;

/** What a block's change is measured by, down to the rows of a card many chats share. */
const ROWS = ':scope > *, [data-jump-key], [data-slot="started-work"]';

interface Measured {
  height: number;
  /** Each row that was drawn, by where it stood from the block's top, in order. */
  rows: readonly { row: Element; top: number }[];
}

/**
 * How far a block's change moved what the reader looks at: the row just
 * pressed, else the first row that began in sight, else everything under the
 * block. A block that itself began in sight moved nothing above it.
 */
export function shiftUnderReader(
  before: Measured,
  after: Measured,
  /** The top of the view, from the block's own top. */
  viewTop: number,
  pressed: Element | null = null,
): number {
  if (viewTop <= 0) {
    return 0;
  }
  const now = new Map(after.rows.map(({ row, top }) => [row, top]));
  const moved = ({ row, top }: Measured['rows'][number]): number | null => {
    const at = now.get(row);
    return at === undefined ? null : at - top;
  };
  if (pressed !== null) {
    const held = before.rows.findLast(({ row }) => row.contains(pressed));
    const shift = held === undefined ? null : moved(held);
    if (shift !== null) {
      return shift;
    }
  }
  for (const row of before.rows) {
    const shift = row.top >= viewTop ? moved(row) : null;
    if (shift !== null) {
      return shift;
    }
  }
  return after.height - before.height;
}

export interface SteadyReader {
  scroller: () => HTMLElement | null;
  /** The view stands by something else: the tail it follows, or a landing. */
  heldElsewhere: () => boolean;
  gestureOwnsScroll: () => boolean;
}

function measure(block: HTMLElement): Measured {
  const zoom = cssZoomOf(block);
  const { top, height } = block.getBoundingClientRect();
  const drawn =
    block.firstElementChild?.checkVisibility?.({
      contentVisibilityAuto: true,
    }) ?? true;
  return {
    height: height / zoom,
    rows: drawn
      ? [...block.querySelectorAll(ROWS)]
          // A row with no box, such as one in a closed fold, stands nowhere.
          .filter((row) => row.getClientRects().length > 0)
          .map((row) => ({
            row,
            top: (row.getBoundingClientRect().top - top) / zoom,
          }))
      : [],
  };
}

/**
 * Keeps the reader's text where it is while rows above it change by themselves,
 * in a chat whose old rows live on: a chat it started finishes, a question is
 * answered elsewhere. The transcript anchors no scroll of its own. Paid before
 * the frame is painted, so nothing is seen to move.
 */
export function keepReaderSteady({
  scroller: scrollerOf,
  heldElsewhere,
  gestureOwnsScroll,
}: SteadyReader): () => void {
  const scroller = scrollerOf();
  if (
    scroller === null ||
    typeof ResizeObserver === 'undefined' ||
    typeof MutationObserver === 'undefined'
  ) {
    return () => undefined;
  }
  const measured = new Map<HTMLElement, Measured | null>();
  let press: { on: Element; at: number } | null = null;

  const observer = new ResizeObserver((entries) => {
    // Out of sight nothing has a size, and the rows come back as they were.
    if (scroller.clientHeight === 0) {
      return;
    }
    const viewTop = scroller.getBoundingClientRect().top;
    const zoom = cssZoomOf(scroller);
    const pressed =
      press !== null && performance.now() - press.at < PRESS_HOLDS_MS
        ? press.on
        : null;
    let owed = -takeRestoredShift(scroller);
    const changed = entries
      .map(({ target }) => ({
        block: target as HTMLElement,
        top: target.getBoundingClientRect().top,
      }))
      .sort((one, other) => one.top - other.top);
    for (const { block, top } of changed) {
      const before = measured.get(block);
      if (before === undefined) {
        continue;
      }
      const after = measure(block);
      measured.set(block, after);
      if (before !== null) {
        // The blocks over it moved it by what is still owed.
        const from = (viewTop - top) / zoom + owed;
        owed += shiftUnderReader(before, after, from, pressed);
      }
    }
    if (Math.abs(owed) >= 0.5 && !heldElsewhere()) {
      payBackShift(scroller, owed, gestureOwnsScroll);
    }
  });
  const watchBlocks = (): void => {
    const blocks = new Set(
      [...scroller.children].filter(
        (child): child is HTMLElement => child instanceof HTMLElement,
      ),
    );
    for (const block of measured.keys()) {
      if (!blocks.has(block)) {
        observer.unobserve(block);
        measured.delete(block);
      }
    }
    for (const block of blocks) {
      if (!measured.has(block)) {
        // Its first size is told right after it is laid out.
        measured.set(block, null);
        observer.observe(block);
      }
    }
  };
  watchBlocks();
  const children = new MutationObserver(watchBlocks);
  children.observe(scroller, { childList: true });
  const onPress = ({ target }: Event): void => {
    if (target instanceof Element) {
      press = { on: target, at: performance.now() };
    }
  };
  scroller.addEventListener('pointerdown', onPress, { capture: true });
  scroller.addEventListener('keydown', onPress, { capture: true });
  return () => {
    observer.disconnect();
    children.disconnect();
    scroller.removeEventListener('pointerdown', onPress, { capture: true });
    scroller.removeEventListener('keydown', onPress, { capture: true });
  };
}
