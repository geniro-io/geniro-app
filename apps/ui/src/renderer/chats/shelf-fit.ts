import { type RefObject, useLayoutEffect, useState } from 'react';

import { SHELF_NEEDS_USER_SELECTOR } from './shelf-chip';

/** Marks a shelf item the folded row has no room for: out of flow, invisible and inert. */
export const SHELF_HIDDEN_ATTR = 'data-shelf-hidden';
/** Marks the one item the row shows although it is wider than the row, so it may give way. */
export const SHELF_SQUEEZED_ATTR = 'data-shelf-squeezed';
/** The fold control, which sits among the items but is never one of them. */
export const SHELF_MORE_SLOT = 'shelf-more';
/**
 * Unseen "9 more" and "99 more" chips the fit reserves room by: the one with as
 * many digits as the shelf has items, so the room never follows the count it
 * decides (the figures are tabular).
 */
export const SHELF_MORE_SIZER_SLOT = 'shelf-more-sizer';
/** The status counter the folded row always shows, whatever else it hides: who works on the thread. */
export const SHELF_KEPT_SLOT = 'working-agents-toggle';

export interface ShelfFitInput {
  /** Widths of the content chips, left to right. */
  content: readonly number[];
  /** Widths of the status counters, left to right. */
  status: readonly number[];
  /** Which status counters are shown whatever else has no room. */
  statusKept?: readonly boolean[];
  /** The row's content width. */
  available: number;
  /** The gap between two neighbours. */
  gap: number;
  /** The width of the "N more" chip. */
  more: number;
}

export interface ShelfFitResult {
  contentShown: boolean[];
  statusShown: boolean[];
  /** The first item is shown although it alone is wider than the row. */
  squeezed: boolean;
}

function span(widths: readonly number[], gap: number): number {
  return widths.length === 0
    ? 0
    : widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1);
}

/**
 * Which items the one-line shelf shows: everything when everything fits, else
 * the kept status counters first, then the content chips from the left up to
 * the first that has no room, and then, in the room still left, the other
 * status counters from the right end up to the first that has none — every shown chip whole and in its usual place, beside
 * the "N more" chip. While counters exist, one gap is held back for the gap
 * between the content group and the status group, which stands even when every
 * counter is hidden.
 */
export function fitShelf({
  content,
  status,
  statusKept = [],
  available,
  gap,
  more,
}: ShelfFitInput): ShelfFitResult {
  if (span([...content, ...status], gap) <= available) {
    return {
      contentShown: content.map(() => true),
      statusShown: status.map(() => true),
      squeezed: false,
    };
  }
  const room = status.length > 0 ? available - gap : available;
  const contentShown = content.map(() => false);
  const statusShown = status.map(() => false);
  let used = more;
  status.forEach((width, index) => {
    if (statusKept[index] === true) {
      statusShown[index] = true;
      used += gap + width;
    }
  });
  const place = (
    widths: readonly number[],
    shown: boolean[],
    indexes: number[],
  ): void => {
    for (const index of indexes) {
      const next = used + gap + (widths[index] ?? 0);
      if (next > room) {
        return;
      }
      shown[index] = true;
      used = next;
    }
  };
  place(
    content,
    contentShown,
    content.map((_, index) => index),
  );
  if (content.length > 0 && !contentShown[0]) {
    contentShown[0] = true;
    return { contentShown, statusShown, squeezed: true };
  }
  place(
    status,
    statusShown,
    status
      .map((_, index) => index)
      .filter((index) => statusKept[index] !== true)
      .reverse(),
  );
  if (used === more) {
    statusShown[status.length - 1] = true;
    return { contentShown, statusShown, squeezed: true };
  }
  return { contentShown, statusShown, squeezed: false };
}

export interface ShelfFit {
  /** Items the folded row has no room for. */
  hidden: number;
  /** One of those items wears an attention or destructive fill. */
  needsUser: boolean;
}

const NO_FIT: ShelfFit = { hidden: 0, needsUser: false };

function itemsOf(group: Element | null): HTMLElement[] {
  if (group === null) {
    return [];
  }
  return [...group.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement &&
      child.dataset.slot !== SHELF_MORE_SLOT &&
      child.dataset.slot !== SHELF_MORE_SIZER_SLOT,
  );
}

function mark(item: HTMLElement, hidden: boolean, squeezed: boolean): void {
  item.toggleAttribute(SHELF_HIDDEN_ATTR, hidden);
  item.toggleAttribute(SHELF_SQUEEZED_ATTR, squeezed);
  item.toggleAttribute('inert', hidden);
  if (hidden) {
    item.setAttribute('aria-hidden', 'true');
  } else {
    item.removeAttribute('aria-hidden');
  }
}

/**
 * Fits the shelf's items into its one line, read from the row's own geometry:
 * each item's width, the row's content width and its gap. Items with no room
 * are marked (`SHELF_HIDDEN_ATTR`, inert, aria-hidden) while `apply` holds;
 * the count is returned either way, so an unfolded shelf still knows whether
 * folding it would hide anything. Re-measured when the row or any item resizes
 * and when items come and go.
 */
export function useShelfFit(
  row: RefObject<HTMLElement | null>,
  apply: boolean,
): ShelfFit {
  const [fit, setFit] = useState<ShelfFit>(NO_FIT);
  useLayoutEffect(() => {
    const shelf = row.current;
    if (shelf === null) {
      return undefined;
    }
    const groups = (): [Element | null, Element | null] => [
      shelf.querySelector('[data-slot="composer-shelf-chips"]'),
      shelf.querySelector('[data-slot="shelf-status"]'),
    ];
    const measure = (): void => {
      const box = shelf.getBoundingClientRect();
      // Rects are viewport pixels; layout widths differ from them under a CSS zoom.
      const scale = shelf.offsetWidth > 0 ? box.width / shelf.offsetWidth : 1;
      const widthOf = (element: Element): number =>
        element.getBoundingClientRect().width / scale;
      const [chips, status] = groups();
      for (const item of [...itemsOf(chips), ...itemsOf(status)]) {
        item.removeAttribute(SHELF_SQUEEZED_ATTR);
      }
      const content = itemsOf(chips).filter((item) => widthOf(item) > 0);
      const counters = itemsOf(status).filter((item) => widthOf(item) > 0);
      const style = getComputedStyle(shelf);
      const total = content.length + counters.length;
      const more = shelf.querySelector(
        `[data-slot="${SHELF_MORE_SIZER_SLOT}"][data-digits="${total < 10 ? 1 : 2}"]`,
      );
      const result = fitShelf({
        content: content.map(widthOf),
        status: counters.map(widthOf),
        statusKept: counters.map(
          (item) => item.dataset.slot === SHELF_KEPT_SLOT,
        ),
        available:
          shelf.clientWidth -
          (parseFloat(style.paddingLeft) || 0) -
          (parseFloat(style.paddingRight) || 0),
        gap: parseFloat(style.columnGap) || 0,
        more: more === null ? 0 : widthOf(more),
      });
      const hiddenItems: HTMLElement[] = [];
      const place = (
        items: HTMLElement[],
        shown: boolean[],
        squeezes: boolean,
      ): void => {
        items.forEach((item, index) => {
          const hidden = !shown[index];
          if (hidden) {
            hiddenItems.push(item);
          }
          mark(item, apply && hidden, apply && squeezes && !hidden);
        });
      };
      place(content, result.contentShown, result.squeezed);
      place(
        counters,
        result.statusShown,
        result.squeezed && !result.contentShown.some(Boolean),
      );
      const next: ShelfFit = {
        hidden: hiddenItems.length,
        needsUser: hiddenItems.some(
          (item) =>
            item.matches(SHELF_NEEDS_USER_SELECTOR) ||
            item.querySelector(SHELF_NEEDS_USER_SELECTOR) !== null,
        ),
      };
      setFit((prev) =>
        prev.hidden === next.hidden && prev.needsUser === next.needsUser
          ? prev
          : next,
      );
    };
    const resize =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => measure())
        : null;
    const watch = (): void => {
      if (resize === null) {
        return;
      }
      resize.disconnect();
      resize.observe(shelf);
      for (const group of groups()) {
        for (const child of group?.children ?? []) {
          resize.observe(child);
        }
      }
    };
    const mutations = new MutationObserver(() => {
      watch();
      measure();
    });
    for (const group of groups()) {
      if (group !== null) {
        mutations.observe(group, { childList: true });
      }
    }
    watch();
    measure();
    return () => {
      mutations.disconnect();
      resize?.disconnect();
      for (const group of groups()) {
        for (const item of itemsOf(group)) {
          mark(item, false, false);
        }
      }
    };
  }, [row, apply]);
  return fit;
}
