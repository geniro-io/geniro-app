/** How far inside the transcript's bottom edge its foot is looked at, in pixels. */
const FOOT_INSET_PX = 8;

/**
 * Whether the reader can see the transcript `scroller` now: at its middle and
 * at its foot, where its newest rows stand, the page shows this chat and not
 * another window, a dialog or a sheet over it. A chat panned or clipped out of
 * the screen shows nothing there either.
 */
export function isUncovered(scroller: HTMLElement): boolean {
  const pane = scroller.parentElement ?? scroller;
  const { left, top, width, bottom } = scroller.getBoundingClientRect();
  const middle = left + width / 2;
  return [(top + bottom) / 2, bottom - FOOT_INSET_PX].every((y) =>
    pane.contains(document.elementFromPoint(middle, y)),
  );
}
