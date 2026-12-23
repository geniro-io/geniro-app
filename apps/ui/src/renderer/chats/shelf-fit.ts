import {
  createContext,
  type RefObject,
  useContext,
  useLayoutEffect,
  useState,
} from 'react';

import { POPOVER_PANEL_SELECTOR } from '../components/ui/popover';
import { SHELF_NEEDS_USER_SELECTOR } from './shelf-chip';

/** Set on a shelf too narrow for every chip's words; its chips then draw their glyphs. */
export const SHELF_COMPACT_ATTR = 'data-shelf-compact';

const ShelfCompactContext = createContext(false);
export const ShelfCompactProvider = ShelfCompactContext.Provider;

/** Whether the shelf around a chip is folded to glyphs, where a press opens the chip's data instead of acting unseen. */
export function useShelfCompact(): boolean {
  return useContext(ShelfCompactContext);
}

interface Sides {
  left: boolean;
  right: boolean;
}

export interface ShelfFit {
  compact: boolean;
  /** Which sides of the scrolled row have chips out of sight. */
  more: Sides;
  /** Which of those sides hide a chip that needs the user. */
  needsUser: Sides;
}

const NO_SIDES: Sides = { left: false, right: false };
const NO_FIT: ShelfFit = {
  compact: false,
  more: NO_SIDES,
  needsUser: NO_SIDES,
};

const same = (a: Sides, b: Sides): boolean =>
  a.left === b.left && a.right === b.right;

/**
 * Whether the shelf has room for every chip's words, read by drawing them and
 * measuring, so the answer never depends on the mode it is in. A shelf already
 * folded stays folded while a chip's panel is open, which unfolding would
 * remount. Folded chips that still do not fit scroll sideways; a wheel turns
 * the row too, for a mouse that has no sideways one.
 */
export function useShelfFit(
  row: RefObject<HTMLElement | null>,
  scroller: RefObject<HTMLElement | null>,
): ShelfFit {
  const [fit, setFit] = useState<ShelfFit>(NO_FIT);
  useLayoutEffect(() => {
    const shelf = row.current;
    const box = scroller.current;
    if (shelf === null || box === null) {
      return undefined;
    }
    const read = (): ShelfFit => {
      const more: Sides = {
        left: box.scrollLeft > 1,
        right: box.scrollLeft + box.clientWidth < box.scrollWidth - 1,
      };
      const view = box.getBoundingClientRect();
      const wanting =
        more.left || more.right
          ? [...box.querySelectorAll(SHELF_NEEDS_USER_SELECTOR)].map((chip) =>
              chip.getBoundingClientRect(),
            )
          : [];
      return {
        compact: shelf.hasAttribute(SHELF_COMPACT_ATTR),
        more,
        needsUser: {
          left: more.left && wanting.some((rect) => rect.left < view.left),
          right: more.right && wanting.some((rect) => rect.right > view.right),
        },
      };
    };
    const publish = (): void => {
      const next = read();
      setFit((prev) =>
        prev.compact === next.compact &&
        same(prev.more, next.more) &&
        same(prev.needsUser, next.needsUser)
          ? prev
          : next,
      );
    };
    const measure = (): void => {
      const held =
        shelf.hasAttribute(SHELF_COMPACT_ATTR) &&
        shelf.querySelector(POPOVER_PANEL_SELECTOR) !== null;
      if (!held) {
        const scrolled = box.scrollLeft;
        shelf.removeAttribute(SHELF_COMPACT_ATTR);
        shelf.toggleAttribute(
          SHELF_COMPACT_ATTR,
          box.scrollWidth > box.clientWidth,
        );
        box.scrollLeft = scrolled;
      }
      publish();
    };
    const turn = (event: WheelEvent): void => {
      if (
        box.scrollWidth <= box.clientWidth ||
        Math.abs(event.deltaY) <= Math.abs(event.deltaX)
      ) {
        return;
      }
      box.scrollLeft += event.deltaY;
      event.preventDefault();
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
      resize.observe(box);
      for (const group of box.children) {
        for (const chip of group.children) {
          resize.observe(chip);
        }
      }
    };
    const mutations = new MutationObserver(() => {
      watch();
      measure();
    });
    mutations.observe(shelf, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    box.addEventListener('scroll', publish, { passive: true });
    box.addEventListener('wheel', turn, { passive: false });
    watch();
    measure();
    return () => {
      mutations.disconnect();
      resize?.disconnect();
      box.removeEventListener('scroll', publish);
      box.removeEventListener('wheel', turn);
      shelf.removeAttribute(SHELF_COMPACT_ATTR);
    };
  }, [row, scroller]);
  return fit;
}
