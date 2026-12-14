import type { BrowserBounds } from './contracts';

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
