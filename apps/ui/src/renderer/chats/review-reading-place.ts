import { nearestLine } from './review-diff-model';

/** The line of code at the top of the reading pane, and where it stood there. */
export interface ReadingPlace {
  /** The review key of the file the line is in. */
  key: string;
  /** `new:12` or `old:3`. */
  line: string;
  text: string;
  /** Pixels from the pane's top edge to the line's. */
  top: number;
}

const ROW = '[data-review-line]';

const textOf = (row: Element): string =>
  row.querySelector('[data-slot="review-line-code"]')?.textContent ?? '';

const numberOf = (row: HTMLElement): number =>
  Number(row.dataset.reviewLine!.split(':')[1]);

/** Null at the top of the pane, where there is nothing to return to. */
export function readingPlaceOf(pane: HTMLElement): ReadingPlace | null {
  if (pane.scrollTop <= 0) {
    return null;
  }
  const rows = pane.querySelectorAll<HTMLElement>(ROW);
  const top = pane.getBoundingClientRect().top;
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (rows[middle]!.getBoundingClientRect().bottom > top) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  const row = rows[low];
  const key = row
    ?.closest('[data-review-key]')
    ?.getAttribute('data-review-key');
  return row === undefined || !key
    ? null
    : {
        key,
        line: row.dataset.reviewLine!,
        text: textOf(row),
        top: row.getBoundingClientRect().top - top,
      };
}

/** Puts the line back where it was read; false when its file no longer shows it. */
export function returnToReadingPlace(
  pane: HTMLElement,
  place: ReadingPlace,
): boolean {
  const [side, number] = place.line.split(':');
  const card = [...pane.querySelectorAll('[data-review-key]')].find(
    (element) => element.getAttribute('data-review-key') === place.key,
  );
  const same = [...(card?.querySelectorAll<HTMLElement>(ROW) ?? [])].filter(
    (row) =>
      row.dataset.reviewLine!.startsWith(`${side}:`) &&
      textOf(row) === place.text,
  );
  if (same.length === 0) {
    return false;
  }
  const at = nearestLine(same.map(numberOf), Number(number));
  const row = same.find((one) => numberOf(one) === at)!;
  pane.scrollTop +=
    row.getBoundingClientRect().top -
    pane.getBoundingClientRect().top -
    place.top;
  return true;
}
