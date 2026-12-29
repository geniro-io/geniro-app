/** How far inside the transcript's bottom edge its foot is looked at, in pixels. */
const FOOT_INSET_PX = 8;

/** The band a phone's Latest stands on, over the foot of the transcript beside it. */
export const TAIL_BAND_SLOT = 'tail-band';

/** Where the rows of `scroller` stop being readable: at its bottom edge, or at the top of the band Latest stands on. */
export function readingFootOf(scroller: HTMLElement): number {
  const { bottom } = scroller.getBoundingClientRect();
  const band = scroller.parentElement
    ?.querySelector(
      `:scope > [data-slot="transcript-floats"] [data-slot="${TAIL_BAND_SLOT}"][data-shown]`,
    )
    ?.getBoundingClientRect();
  return band === undefined || band.height === 0
    ? bottom
    : Math.min(bottom, band.top);
}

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
