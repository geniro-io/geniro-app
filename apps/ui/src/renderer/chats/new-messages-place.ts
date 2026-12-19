import { cssZoomOf } from '../components/ui/css-zoom';
import { NEW_MESSAGES_DIVIDER_SLOT } from './new-messages-divider';

/** Where the New messages line stands in the scroller's content, in the content's own pixels. */
export interface LineBox {
  top: number;
  height: number;
}

export function lineBoxOf(scroller: HTMLElement): LineBox | null {
  const line = scroller.querySelector<HTMLElement>(
    `[data-slot="${NEW_MESSAGES_DIVIDER_SLOT}"]`,
  );
  if (line === null) {
    return null;
  }
  const box = line.getBoundingClientRect();
  const zoom = cssZoomOf(scroller);
  return {
    top:
      (box.top - scroller.getBoundingClientRect().top) / zoom +
      scroller.scrollTop,
    height: box.height / zoom,
  };
}

/**
 * How far `scrollTop` must move so the text under the reader stays where it
 * was when the line goes from `before` to `after`: a line that stands at or
 * above the top of the view pushes everything below it, the reader's text
 * included, by its own height; one below the view moves nothing they see.
 */
export function placeShift(
  scrollTop: number,
  before: LineBox | null,
  after: LineBox | null,
): number {
  let readingAt = scrollTop;
  let shift = 0;
  if (before !== null && before.top <= readingAt) {
    readingAt -= before.height;
    shift -= before.height;
  }
  if (after !== null && after.top <= readingAt) {
    shift += after.height;
  }
  return shift;
}
