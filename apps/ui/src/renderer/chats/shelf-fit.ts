import { type RefObject, useLayoutEffect, useState } from 'react';

import { FOCUSABLE_SELECTOR, tabStops } from '../components/ui/focus-trap';
import { POPOVER_PANEL_SELECTOR } from '../components/ui/popover';
import { SHELF_NEEDS_USER_SELECTOR } from './shelf-chip';

/** Marks a shelf item the row has no room for: out of flow, invisible and inert. */
export const SHELF_HIDDEN_ATTR = 'data-shelf-hidden';
/** Marks, in the overflow list, the copy of an item the row itself shows. */
export const SHELF_MIRRORED_ATTR = 'data-shelf-mirrored';
/** Marks the one item the row shows although it is wider than the row, so it may give way. */
export const SHELF_SQUEEZED_ATTR = 'data-shelf-squeezed';
/** The "N more" control, which sits among the items but is never one of them. */
export const SHELF_MORE_SLOT = 'shelf-more';
/**
 * Unseen "9 more" and "99 more" chips the fit reserves room by: the one with as
 * many digits as the shelf has items, so the room never follows the count it
 * decides (the figures are tabular).
 */
export const SHELF_MORE_SIZER_SLOT = 'shelf-more-sizer';
/** The status counter the row always shows, whatever else it hides: who works on the thread. */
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
  /** Items the row has no room for. */
  hidden: number;
  /** One of those items wears an attention or destructive fill. */
  needsUser: boolean;
  /** The keys of the items the row does show (`shelfItemKeys`). */
  shown: ReadonlySet<string>;
}

const NO_FIT: ShelfFit = { hidden: 0, needsUser: false, shown: new Set() };

/** One name per item, the same for the row and for its copy in the overflow list: its slot and which of that slot it is. */
export function shelfItemKeys(items: readonly HTMLElement[]): string[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const slot = item.dataset.slot ?? item.tagName;
    const nth = seen.get(slot) ?? 0;
    seen.set(slot, nth + 1);
    return `${slot}#${nth}`;
  });
}

/**
 * Leaves in the overflow list only the copies of what the row does not show, and
 * answers how many are left. A copy whose panel stands open is left until it
 * closes, so the panel never goes from under the reader; focus in a copy about
 * to go moves to the same chip on the row.
 */
export function markShelfMirror(
  list: HTMLElement,
  shown: ReadonlySet<string>,
): number {
  const items = [...list.children].filter(
    (child): child is HTMLElement => child instanceof HTMLElement,
  );
  let left = 0;
  shelfItemKeys(items).forEach((key, index) => {
    const item = items[index]!;
    const mirrored =
      shown.has(key) && item.querySelector(POPOVER_PANEL_SELECTOR) === null;
    if (mirrored && item.contains(document.activeElement)) {
      focusRowItem(list, item, key);
    }
    item.toggleAttribute(SHELF_MIRRORED_ATTR, mirrored);
    item.toggleAttribute('inert', mirrored);
    left += mirrored ? 0 : 1;
  });
  return left;
}

/** An item's controls in Tab order; the item may be one itself. */
function controlsOf(item: HTMLElement): HTMLElement[] {
  return item.matches(FOCUSABLE_SELECTOR)
    ? [item, ...tabStops(item)]
    : tabStops(item);
}

function focusRowItem(list: HTMLElement, copy: HTMLElement, key: string): void {
  const at = controlsOf(copy).indexOf(document.activeElement as HTMLElement);
  const items = rowItemsOf(list.closest('[data-slot="composer-shelf"]'));
  const item = items[shelfItemKeys(items).indexOf(key)];
  if (item !== undefined) {
    controlsOf(item)[Math.max(at, 0)]?.focus({ preventScroll: true });
  }
}

/** The row's content group and its status group. */
function groupsOf(shelf: Element | null): [Element | null, Element | null] {
  return [
    shelf?.querySelector('[data-slot="composer-shelf-chips"]') ?? null,
    shelf?.querySelector('[data-slot="shelf-status"]') ?? null,
  ];
}

/** The row's items, in the order their keys are counted. */
function rowItemsOf(shelf: Element | null): HTMLElement[] {
  return groupsOf(shelf).flatMap(itemsOf);
}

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
 * are marked (`SHELF_HIDDEN_ATTR`, inert, aria-hidden). Re-measured when the row
 * or any item resizes and when items come and go.
 */
export function useShelfFit(row: RefObject<HTMLElement | null>): ShelfFit {
  const [fit, setFit] = useState<ShelfFit>(NO_FIT);
  useLayoutEffect(() => {
    const shelf = row.current;
    if (shelf === null) {
      return undefined;
    }
    const groups = (): [Element | null, Element | null] => groupsOf(shelf);
    const measure = (): void => {
      const box = shelf.getBoundingClientRect();
      // Rects are viewport pixels; layout widths differ from them under a CSS zoom.
      const scale = shelf.offsetWidth > 0 ? box.width / shelf.offsetWidth : 1;
      const widthOf = (element: Element): number =>
        element.getBoundingClientRect().width / scale;
      const [chips, status] = groups();
      const all = rowItemsOf(shelf);
      for (const item of all) {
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
          mark(item, hidden, squeezes && !hidden);
        });
      };
      place(content, result.contentShown, result.squeezed);
      place(
        counters,
        result.statusShown,
        result.squeezed && !result.contentShown.some(Boolean),
      );
      const keys = shelfItemKeys(all);
      const next: ShelfFit = {
        hidden: hiddenItems.length,
        needsUser: hiddenItems.some(
          (item) =>
            item.matches(SHELF_NEEDS_USER_SELECTOR) ||
            item.querySelector(SHELF_NEEDS_USER_SELECTOR) !== null,
        ),
        shown: new Set(
          keys.filter((_, index) => !hiddenItems.includes(all[index]!)),
        ),
      };
      setFit((prev) =>
        prev.hidden === next.hidden &&
        prev.needsUser === next.needsUser &&
        prev.shown.size === next.shown.size &&
        [...next.shown].every((key) => prev.shown.has(key))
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
  }, [row]);
  return fit;
}
