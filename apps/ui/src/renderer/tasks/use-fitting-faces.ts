import { type RefObject, useLayoutEffect, useState } from 'react';

const MOST_FACES = 3;

/** The most faces, up to three, whose stack (with its +N) fits in `room`; at least one, and both of two, since a +1 is as wide as a face. */
export function facesThatFit(
  room: number,
  faceWidth: number,
  faceStep: number,
  total: number,
): number {
  for (let faces = Math.min(total, MOST_FACES); faces > 1; faces -= 1) {
    const circles = faces + (total > faces ? 1 : 0);
    if (faceWidth + (circles - 1) * faceStep <= room) {
      return faces;
    }
  }
  return total === 2 ? 2 : 1;
}

/** The words' own width, which a truncating or a growing box does not change. */
function textWidthOf(element: Element): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect().width;
}

const boxOf = (element: Element): DOMRect => element.getBoundingClientRect();

function gapOf(element: Element): number {
  return Number.parseFloat(getComputedStyle(element).columnGap) || 0;
}

/** Null while the row is not laid out, or holds no stack to measure. */
function facesForRow(row: HTMLElement, total: number): number | null {
  const stack = row.querySelector('[data-slot="avatar-stack"]');
  const name = stack?.nextElementSibling;
  const [first, second] = stack?.children ?? [];
  const width = boxOf(row).width;
  if (width === 0 || !stack?.parentElement || !name || !first || !second) {
    return null;
  }
  const age = row.querySelector('time');
  const room =
    width -
    (age?.parentElement ? boxOf(age).width + gapOf(age.parentElement) : 0) -
    gapOf(stack.parentElement) -
    textWidthOf(name);
  return facesThatFit(
    room,
    boxOf(first).width,
    boxOf(second).left - boxOf(first).left,
    total,
  );
}

/**
 * How many faces of a `total`-strong team fit beside the team's name and the age
 * on one line of the footer `row`.
 */
export function useFittingFaces(
  row: RefObject<HTMLElement | null>,
  total: number,
  words: string,
): number {
  const [faces, setFaces] = useState(MOST_FACES);
  useLayoutEffect(() => {
    const element = row.current;
    if (element === null || total < 2) {
      return;
    }
    const measure = (): void => {
      const next = facesForRow(element, total);
      if (next !== null) {
        setFaces(next);
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [row, total, words]);
  return faces;
}
