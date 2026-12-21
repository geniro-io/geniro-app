import { textWidth } from './text-width';

/** The canvas and the layout round a width differently. */
const ROUNDING_PX = 1;

/** Whether a shortened form of `full` fits the width an element was measured at, in its own font; null while it has no width. */
export function fitsWithin(
  element: HTMLElement | null,
  width: number,
  full: string,
): ((candidate: string) => boolean) | null {
  if (element === null || width === 0) {
    return null;
  }
  const style = getComputedStyle(element);
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return (candidate) => {
    const wide = textWidth(candidate, font);
    const room = candidate === full ? ROUNDING_PX : -ROUNDING_PX;
    return wide === null || wide <= width + room;
  };
}
