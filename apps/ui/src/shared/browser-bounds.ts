import {
  type BrowserBounds,
  type BrowserPageWidth,
  PHONE_PAGE_WIDTH,
} from './contracts';

/**
 * The box a native view takes for the pane's measured one: whole pixels. Main
 * places the view with it and the pane stands its still in it, or the page
 * moves as the two swap.
 */
export function wholeBounds(bounds: BrowserBounds): BrowserBounds {
  return {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height),
  };
}

/** What stays free above and under a phone's page. */
const PHONE_PAGE_MARGIN = 14;

/**
 * Where in the pane's room a page stands: all of it, or, held at a width, that
 * width in the middle, drawn smaller where the pane is narrower.
 */
export function pageBounds(
  room: { x: number; y: number; width: number; height: number },
  pageWidth: BrowserPageWidth | null,
): BrowserBounds {
  const { x, y, width, height } = room;
  if (pageWidth === null) {
    return { x, y, width, height };
  }
  const shown = Math.min(pageWidth, width);
  const margin =
    pageWidth === PHONE_PAGE_WIDTH && height > PHONE_PAGE_MARGIN * 3
      ? PHONE_PAGE_MARGIN
      : 0;
  return {
    x: x + (width - shown) / 2,
    y: y + margin,
    width: shown,
    height: height - margin * 2,
    room: { width, height },
  };
}
