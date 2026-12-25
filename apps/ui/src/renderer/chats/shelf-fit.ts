import {
  createContext,
  type RefObject,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { POPOVER_PANEL_SELECTOR } from '../components/ui/popover';
import { focusOnNothing } from '../components/ui/return-focus';
import { SHELF_NEEDS_USER_SELECTOR } from './shelf-chip';

/** Set while a shelf measures itself: what stands for chips still being read then takes the room they may need. */
export const SHELF_MEASURING_ATTR = 'data-shelf-measuring';

/** Marks a shelf whose chips were drawn after a wait, when the reader may already be reaching for the others. */
export const SHELF_WAITED_ATTR = 'data-shelf-waited';

/** Set on a shelf too narrow for every chip's words; its chips then draw their glyphs. */
export const SHELF_COMPACT_ATTR = 'data-shelf-compact';

const ShelfCompactContext = createContext(false);
export const ShelfCompactProvider = ShelfCompactContext.Provider;

/** Whether the shelf around a chip is folded to glyphs, where a press opens the chip's data instead of acting unseen. */
export function useShelfCompact(): boolean {
  return useContext(ShelfCompactContext);
}

/** Whether each control is still under the point that was its centre in `before`. */
function stayUnderFinger(before: ReadonlyMap<Element, number>): boolean {
  return [...before].every(([control, centre]) => {
    const { left, right } = control.getBoundingClientRect();
    return centre >= left && centre <= right;
  });
}

const controlsOf = (shelf: HTMLElement): Element[] => [
  ...shelf.querySelectorAll('button, a[href]'),
];

function centresOf(controls: readonly Element[]): Map<Element, number> {
  return new Map(
    controls.map((control) => {
      const { left, width } = control.getBoundingClientRect();
      return [control, left + width / 2];
    }),
  );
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

/** A focused chip, named by the slot its two forms share and its place in that slot. */
interface FocusedChip {
  node: Element;
  slot: string;
  index: number;
}

const slotted = (shelf: HTMLElement, slot: string): HTMLElement[] => [
  ...shelf.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`),
];

function focusedChip(shelf: HTMLElement): FocusedChip | null {
  const node = document.activeElement;
  if (node === null || !shelf.contains(node)) {
    return null;
  }
  const chip = node.closest<HTMLElement>('[data-slot]');
  const slot = chip?.dataset.slot;
  if (!chip || slot === undefined) {
    return null;
  }
  return { node, slot, index: slotted(shelf, slot).indexOf(chip) };
}

/**
 * Focuses the chip's other form, when folding or unfolding took the focused one
 * off the page, or its stand-in, when folding only hides it. A wide reading has
 * nothing to press, so it takes focus itself until focus moves on: a neighbour
 * would act on the next Enter.
 */
function refocus(shelf: HTMLElement, chip: FocusedChip): void {
  const active = document.activeElement;
  const standIn =
    chip.node.isConnected && shelf.hasAttribute(SHELF_COMPACT_ATTR)
      ? (chip.node as HTMLElement).dataset.shelfStandIn
      : undefined;
  const lost =
    standIn === undefined
      ? !chip.node.isConnected && focusOnNothing(active)
      : active === chip.node || focusOnNothing(active);
  if (!lost) {
    return;
  }
  const next =
    standIn === undefined
      ? slotted(shelf, chip.slot)[chip.index]
      : slotted(shelf, standIn)[0];
  if (next === undefined) {
    return;
  }
  const control = next.matches('button, a[href]')
    ? next
    : next.querySelector<HTMLElement>('button, a[href]');
  if (control !== null) {
    control.focus();
    return;
  }
  next.tabIndex = -1;
  next.addEventListener('blur', () => next.removeAttribute('tabindex'), {
    once: true,
  });
  next.focus();
}

/**
 * Whether the shelf has room for every chip's words, read by drawing them and
 * measuring, so the answer never depends on the mode it is in. A shelf already
 * folded stays folded while a chip's panel is open, which unfolding would
 * remount, and, at one width, once chips came after a wait, while unfolding
 * would take a control from under a finger; focus follows a chip the change of
 * mode does remount. Folded chips
 * that still do not fit scroll sideways; a wheel turns the row too, for a mouse
 * that has no sideways one.
 */
export function useShelfFit(
  row: RefObject<HTMLElement | null>,
  scroller: RefObject<HTMLElement | null>,
): ShelfFit {
  const [fit, setFit] = useState<ShelfFit>(NO_FIT);
  const shown = useRef(NO_FIT.compact);
  const focused = useRef<FocusedChip | null>(null);
  const width = useRef(0);
  const known = useRef<ReadonlySet<Element>>(new Set());
  useLayoutEffect(() => {
    shown.current = fit.compact;
    const chip = focused.current;
    focused.current = null;
    if (chip !== null && row.current !== null) {
      refocus(row.current, chip);
    }
  }, [fit.compact, row]);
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
    const publish = (chip: FocusedChip | null): void => {
      const next = read();
      if (next.compact !== shown.current) {
        focused.current = chip;
      }
      setFit((prev) =>
        prev.compact === next.compact &&
        same(prev.more, next.more) &&
        same(prev.needsUser, next.needsUser)
          ? prev
          : next,
      );
    };
    const measure = (): void => {
      // Read before the mode flips, which can hide the focused chip.
      const chip = focusedChip(shelf);
      const held =
        shelf.hasAttribute(SHELF_COMPACT_ATTR) &&
        shelf.querySelector(POPOVER_PANEL_SELECTOR) !== null;
      if (!held) {
        const scrolled = box.scrollLeft;
        const settling =
          shelf.hasAttribute(SHELF_COMPACT_ATTR) &&
          box.clientWidth === width.current &&
          shelf.querySelector(`[${SHELF_WAITED_ATTR}]`) !== null;
        const controls = controlsOf(shelf);
        // Chips that came just now were under no finger yet.
        const before = settling
          ? centresOf(controls.filter((one) => known.current.has(one)))
          : null;
        shelf.removeAttribute(SHELF_COMPACT_ATTR);
        shelf.setAttribute(SHELF_MEASURING_ATTR, '');
        const fits = box.scrollWidth <= box.clientWidth;
        shelf.removeAttribute(SHELF_MEASURING_ATTR);
        shelf.toggleAttribute(
          SHELF_COMPACT_ATTR,
          !fits || (before !== null && !stayUnderFinger(before)),
        );
        width.current = box.clientWidth;
        known.current = new Set(controls);
        box.scrollLeft = scrolled;
      }
      publish(chip);
    };
    const scrolled = (): void => publish(focusedChip(shelf));
    const area = box.parentElement ?? box;
    const turn = (event: WheelEvent): void => {
      const panel =
        event.target instanceof Element
          ? event.target.closest(POPOVER_PANEL_SELECTOR)
          : null;
      // A chip's open panel stays a child of the row and scrolls itself.
      if (
        (panel !== null && area.contains(panel)) ||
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
    box.addEventListener('scroll', scrolled, { passive: true });
    area.addEventListener('wheel', turn, { passive: false });
    watch();
    measure();
    return () => {
      mutations.disconnect();
      resize?.disconnect();
      box.removeEventListener('scroll', scrolled);
      area.removeEventListener('wheel', turn);
      shelf.removeAttribute(SHELF_COMPACT_ATTR);
    };
  }, [row, scroller]);
  return fit;
}
