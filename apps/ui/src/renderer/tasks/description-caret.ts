/**
 * Where a press on a description's RENDERED prose falls in its markdown SOURCE.
 *
 * The description is drawn as markdown, so the prose drops what the markup
 * spells out: emphasis marks, list bullets, a task's checkbox, a link's
 * brackets and target. Walking the text the rendering shows before the press
 * against the source skips those characters and answers the matching offset.
 */

function isBlank(ch: string): boolean {
  return /\s/.test(ch);
}

/**
 * The source offset just after `renderedBefore`, the text the rendering shows
 * before the press. Source characters the rendering did not show are skipped.
 */
export function sourceOffsetOf(source: string, renderedBefore: string): number {
  let i = 0;
  let j = 0;
  while (j < renderedBefore.length && i < source.length) {
    const s = source.charAt(i);
    const r = renderedBefore.charAt(j);
    if (s === r || (isBlank(s) && isBlank(r))) {
      i += 1;
      j += 1;
    } else if (isBlank(s)) {
      i += 1;
    } else if (isBlank(r)) {
      j += 1;
    } else {
      i += 1;
    }
  }
  return i;
}

/**
 * The source offset under a press at (x, y) inside `box`, which renders
 * `source`. Where the browser cannot say where the press landed, the source's end.
 */
export function sourceOffsetAtPoint(
  box: HTMLElement,
  source: string,
  x: number,
  y: number,
): number {
  if (typeof document.caretRangeFromPoint !== 'function') {
    return source.length;
  }
  const caret = document.caretRangeFromPoint(x, y);
  if (caret === null || !box.contains(caret.startContainer)) {
    return source.length;
  }
  const before = document.createRange();
  before.selectNodeContents(box);
  before.setEnd(caret.startContainer, caret.startOffset);
  return sourceOffsetOf(source, before.toString());
}
