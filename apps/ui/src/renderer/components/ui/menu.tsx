import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';

import type { ProfileColor } from '../../../shared/contracts';
import { useReportOverlayOpen } from '../browser-occlusion';
import { useLatestCallback } from '../use-latest-callback';
import { pointOf, useRowHoverGrace } from '../use-pointer-grace';
import { counterZoomStyle } from './css-zoom';
import { closeOnFrameFocus } from './frame-focus';
import { Kbd } from './kbd';
import { MenuAnchorContext } from './menu-anchor';
import { isInModalAbove } from './modal-above';
import { PALETTE_BORDER_CLASS } from './palette';
import { followTrigger, panelFloor, uncappedRect } from './panel-placement';
import { POPOVER_PANEL_SELECTOR, popoverSurface } from './popover';
import { useReturnFocus } from './return-focus';
import { rowHintInk } from './row';
import { Spinner } from './spinner';
import { showInTopLayer, TOP_LAYER_PANEL } from './top-layer';
import { cn } from './utils';

/** One selectable row. `value` is what `onSelect` reports back. */
export interface MenuItem {
  value: string;
  label: string;
  /** Leading glyph — a folder, a branch, a team icon. */
  icon?: React.ReactNode;
  /**
   * A colour this row carries as a LEFT BORDER, from the app's one palette.
   *
   * A border rather than another glyph, and asked for in those words ("там
   * должен быть просто левый бордер вот этого же цвета"). The row already
   * leads with an icon that says what KIND of thing it is, and a second mark
   * beside it would compete with that; an edge stripe is read by position and
   * costs the label no width. It is also how the sidebar already draws a
   * group's colour — a rail down the edge of the rows it owns — so a named
   * agent configuration and a chat group wear their colour the same way.
   *
   * Absent leaves the row exactly as it was: most rows in most menus have no
   * colour, and a transparent placeholder border would shift every label by
   * its width for the sake of the few that do.
   */
  accent?: ProfileColor;
  /** Right-aligned muted text: a qualifier ("ACP", "unavailable"). */
  hint?: string;
  /** A key that runs the item, drawn as an outlined keycap at the right. */
  shortcut?: string;
  /** Native tooltip — where `label` is an abbreviation of something longer. */
  title?: string;
  /** Wraps the label instead of cutting it: for names the user gave, which may differ only at their end. */
  wrap?: boolean;
  /**
   * A second line under {@link label}, small and muted.
   *
   * For a row whose label NAMES something and whose identity is a longer
   * string the user still needs: a saved configuration called "Work account"
   * that is really a directory. Both belong on the row — the name is why the
   * user picked it, the path is which one it actually is — and a picker that
   * can show only one of them has to choose per row, which is what makes a
   * list read as two kinds of thing.
   *
   * Absent leaves the row a single line, which is what every row in every
   * other menu is. Not {@link hint}: that is right-aligned and `shrink-0`, so
   * a path in it would take width from the label rather than sit under it.
   */
  subLabel?: string;
  /** The second line says something the user should not miss. */
  subTone?: 'attention';
  /**
   * An action rather than a choice — rendered without a checkmark column and
   * separated from the choices above it ("Choose folder…").
   */
  action?: boolean;
  /** Picking it closes the menu, even one that stays open on picks: a row that hands the user on to another control. */
  closesMenu?: boolean;
  /**
   * A row whose action is destructive, toned to say so.
   *
   * A tone rather than a caller-supplied class: "the dangerous row" is one
   * decision, and every menu that has one should read the same.
   */
  tone?: 'destructive';
  /**
   * Whether this row carries the checkmark, overriding the menu's own
   * `item.value === value` rule.
   *
   * A menu normally holds ONE choice, so the selected row is the one matching
   * the menu's value. It exists for the menu that holds SEVERAL independent
   * choices at once — a model plus each of that model's own settings, in one
   * panel (`chats/model-settings-select.tsx`) — where a single value can only
   * ever check one of them and every other block would open showing nothing
   * chosen. It is also how a SUBMENU's rows are marked, since a submenu has
   * no `value` of its own (see `paletteMenuItems`). Left undefined, the old
   * rule applies unchanged.
   */
  checked?: boolean;
  /**
   * The rows this one OPENS instead of committing — a second level.
   *
   * A row carrying one is a heading with a value on it: the label names the
   * choice, {@link hint} states where it currently stands, and a chevron says
   * there is more behind it. Nothing about it is a checkbox, so it never takes
   * the checkmark.
   *
   * It exists because one panel could not hold a model AND everything that
   * model can be run with: measured on cursor's `claude-opus-5`, five blocks
   * plus thirty-four model rows is a scroller nobody reads to the end of, and
   * a flat list is what got reported ("сейчас у нас один огромный большой
   * список. У нас должно быть двух-уровневое меню"), with Cursor's own picker
   * as the reference — one compact list of axes, each opening its values.
   */
  submenu?: MenuGroup[];
  /** Gives {@link submenu} a filter field — for a level with many rows. */
  submenuSearchPlaceholder?: string;
  /**
   * Visible but not choosable — an option that exists and cannot be taken.
   *
   * Shown rather than dropped so the absence is explained instead of leaving
   * the user to wonder where an entry went; pair it with {@link hint} carrying
   * the reason ("not installed"). Blocked in BOTH ways a row can be taken: the
   * native `disabled` stops the pointer, and `commit` refuses so a keyboard
   * Enter on a highlighted row cannot slip past it.
   */
  disabled?: boolean;
  /**
   * Working on its press in a menu held open: it takes no other press and keeps
   * focus, so Escape still closes the menu. Its icon turns into the spinner.
   */
  busy?: boolean;
}

/** A titled block of rows ("Recents", "Agents", "Teams"). */
export interface MenuGroup {
  label?: string;
  /**
   * A sentence about this block, in ordinary prose — why it is short, or why
   * the row below is the only one.
   *
   * Distinct from {@link MenuGroup.label}, which is an 11px uppercase
   * micro-label naming a block ("RECENTS"); a sentence set in that treatment
   * outweighs every row beneath it. This wraps, is muted, and reads as an
   * aside.
   *
   * It exists because a control that offers ONE row cannot explain itself from
   * the trigger: the explanation lived in the chip's hover `title`, and nobody
   * hovers a control they have already opened and decided is broken. Put the
   * reason where the question is asked.
   */
  note?: React.ReactNode;
  items: MenuItem[];
}

/**
 * The rows in render order. The highlight is an index into THIS list, and the
 * rows below are numbered by the same arithmetic — keep the two derived from
 * one flattening so a keyboard highlight and a hovered row can never mean
 * different things.
 */
const flatten = (groups: MenuGroup[]): MenuItem[] =>
  groups.flatMap((group) => group.items);

/** The groups as a search for `query` leaves them, the empty ones dropped. */
export function matchingGroups(
  groups: MenuGroup[],
  query: string,
): MenuGroup[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    // An EMPTY group is dropped here exactly as the search branch below drops
    // one it has filtered empty, and for a reason the search branch never had
    // to state: a group renders as a `<div>` whose only content may be its
    // rows, and the group AFTER it draws the hairline that separates blocks.
    // So a caller passing a conditionally-empty group got a blank band with a
    // rule under it — reported against the context-window chip on a cursor
    // model that offers one fixed size, where the sizes group is empty and
    // the `model default` row sits alone beneath an empty box. It reads as a
    // menu that failed to load, which is exactly what it was taken for.
    //
    // Callers compose groups from data, so "this block has nothing in it" is
    // ordinary rather than a caller mistake; the arithmetic above is already
    // written against `visible` rather than `groups`, so nothing downstream
    // notices.
    return groups.filter((group) => group.items.length > 0);
  }
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          // An action row is a command, not a match candidate; filtering it
          // out would strand the user with no way to reach what they were
          // searching for.
          item.action ||
          item.label.toLowerCase().includes(needle) ||
          // The sub-label is on the row in plain sight, so a filter that
          // could not see it would hide rows whose visible text matches.
          (item.subLabel?.toLowerCase().includes(needle) ?? false) ||
          // `title` where set holds the UNABBREVIATED value — a folder row's
          // label is elided at the front, so without this a search for
          // anything in the elided head would find nothing.
          (item.title?.toLowerCase().includes(needle) ?? false),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

/** Breathing room kept between a shortened panel and the window edge. */
const VIEWPORT_MARGIN = 8;

/** Gap between a viewport-anchored panel and the trigger it hangs off. */
const TRIGGER_GAP = 6;

/**
 * How far the box an `absolute` panel is placed in may reach past its trigger
 * on the edge the panel hangs from, or leave it outside across, before the
 * panel is placed `fixed` instead.
 */
const ANCHOR_SLACK = 8;

/**
 * Whether a panel placed against `box` on `side` lands at `trigger`: the box
 * ends at the trigger's edge on that side and holds it across, as a split
 * button's wrapper holds its chevron.
 */
function hangsOff(
  box: DOMRect,
  trigger: DOMRect,
  side: 'top' | 'bottom',
): boolean {
  const vertical =
    side === 'bottom'
      ? box.bottom - trigger.bottom <= ANCHOR_SLACK
      : trigger.top - box.top <= ANCHOR_SLACK;
  const across =
    trigger.left >= box.left - ANCHOR_SLACK &&
    trigger.right <= box.right + ANCHOR_SLACK;
  return vertical && across;
}

/** A panel's floor width, the `min-w-[224px]` on every panel. */
const PANEL_MIN_WIDTH = 224;

export const MENU_PANEL_SELECTOR = '[data-slot="menu-panel"]';

/** A menu's own panel, or a popover's: the surface a row sits in. */
const PANEL_SELECTOR = `${MENU_PANEL_SELECTOR}, ${POPOVER_PANEL_SELECTOR}`;

/**
 * The panel a submenu's row sits in (`holder`), and every panel above it, the
 * holder first (`above`). With no panel around the row, the trigger stands in.
 */
function placeRects(trigger: HTMLElement): {
  holder: DOMRect;
  above: DOMRect[];
} {
  const panels: DOMRect[] = [];
  let panel = trigger.closest<HTMLElement>(PANEL_SELECTOR);
  while (panel) {
    panels.push(panel.getBoundingClientRect());
    panel = panel.parentElement?.closest<HTMLElement>(PANEL_SELECTOR) ?? null;
  }
  const holder = panels[0] ?? trigger.getBoundingClientRect();
  return { holder, above: panels.length > 0 ? panels : [holder] };
}

/** Whether a panel `width` wide at `left` keeps the margin from both window edges. */
function insideWindow(left: number, width: number): boolean {
  return (
    left >= VIEWPORT_MARGIN &&
    left + width <= window.innerWidth - VIEWPORT_MARGIN
  );
}

/** Whether a panel `width` wide at `left`, spanning `top` to `bottom`, touches none of `panels`. */
function clearOf(
  panels: DOMRect[],
  left: number,
  width: number,
  top: number,
  bottom: number,
): boolean {
  return panels.every(
    (panel) =>
      left + width <= panel.left ||
      left >= panel.right ||
      bottom <= panel.top ||
      top >= panel.bottom,
  );
}

/**
 * The left edge of a submenu `width` wide that spans `top` to `bottom`, always
 * beside the panel that holds its row so the pointer reaches it without
 * crossing other rows: right of the holder, then left of it, each first clear
 * of every panel above and then merely inside the window (covering a panel
 * further up, never the holder). Only when neither side fits the window does it
 * take the roomier side of the holder, pulled into the window, and say so with
 * `clear: false`.
 */
function submenuLeft(
  { holder, above }: { holder: DOMRect; above: DOMRect[] },
  width: number,
  top: number,
  bottom: number,
): { left: number; clear: boolean } {
  const rightOf = holder.right + TRIGGER_GAP;
  const leftOf = holder.left - TRIGGER_GAP - width;
  const inWindow = (left: number): boolean => insideWindow(left, width);
  const clearOfAbove = (left: number): boolean =>
    inWindow(left) && clearOf(above, left, width, top, bottom);
  const fits =
    [rightOf, leftOf].find(clearOfAbove) ?? [rightOf, leftOf].find(inWindow);
  if (fits !== undefined) {
    return { left: fits, clear: true };
  }
  const roomRight = window.innerWidth - holder.right - TRIGGER_GAP;
  const roomLeft = holder.left - TRIGGER_GAP;
  const pulled =
    roomLeft > roomRight
      ? leftOf
      : Math.min(rightOf, window.innerWidth - VIEWPORT_MARGIN - width);
  return { left: Math.max(VIEWPORT_MARGIN, pulled), clear: false };
}

/**
 * A panel `width` wide laid over `holder`: from its left edge, else grown left
 * from its right edge, whichever stays inside the window and off every panel
 * further up; failing both, from its left edge pulled into the window.
 */
function replacingLeft(
  { holder, above }: { holder: DOMRect; above: DOMRect[] },
  width: number,
  top: number,
  bottom: number,
): number {
  const further = above.filter((panel) => panel !== holder);
  const fits = [holder.left, holder.right - width].find(
    (left) =>
      insideWindow(left, width) && clearOf(further, left, width, top, bottom),
  );
  return (
    fits ??
    Math.max(
      VIEWPORT_MARGIN,
      Math.min(holder.left, window.innerWidth - VIEWPORT_MARGIN - width),
    )
  );
}

/**
 * The app's dropdown: a token-styled popover list, built from scratch because
 * the native `<select>` menu is drawn by the OS and can render none of what
 * these menus need — section headers, leading icons, a checkmark on the current
 * value, a search field, or an action row. It is also the reason a dropdown can
 * be screenshotted and asserted on at all; the OS menu lives outside the DOM.
 *
 * Positioning is `absolute` against the trigger's wrapper by default; a menu
 * inside a container that CLIPS takes `anchor="viewport"` to escape it, the
 * same mechanism and for the same reason as `Popover`'s.
 */
export function Menu({
  open,
  groups,
  value,
  searchPlaceholder,
  emptyLabel = 'No matches',
  align = 'start',
  side = 'top',
  anchor,
  triggerRef,
  onSelect,
  onClose,
  onCloseSubmenu,
  backLabel,
  onReplaceParent,
  stayOpenOnPick = false,
  labelledBy,
  id,
  whole = false,
  className,
  foot,
}: {
  open: boolean;
  /** Facts under the rows, read and never pressed. */
  foot?: React.ReactNode;
  /** A short fixed set of actions: every row is shown while the window has the room. */
  whole?: boolean;
  groups: MenuGroup[];
  /** The current value — gets the checkmark. */
  value?: string;
  /** Provided = the menu gets a filter field focused on open. */
  searchPlaceholder?: string;
  emptyLabel?: string;
  align?: 'start' | 'end';
  /**
   * Where the panel sits relative to its trigger. `right` is the SUBMENU
   * placement — beside the row that opened it rather than above or below —
   * and is floating-only, since a second level inside a scrolling list has to
   * escape it. It opens right of the panel that holds its row, or left of it
   * when the right has no room clear of the panels above.
   */
  side?: 'top' | 'bottom' | 'right';
  /**
   * What the panel is positioned against. Omitted, it takes
   * {@link MenuAnchorContext} — so a clipping container decides for every menu
   * inside it and callers pass nothing.
   *
   * `viewport` measures the trigger and places the panel `fixed`, the ONLY way
   * out of a clipping ancestor: `overflow-x: visible` cannot be restored on a
   * box that scrolls vertically, since CSS forces both axes non-visible
   * together. Measured in a dialog whose branch picker opened upward inside
   * `Dialog`'s `overflow-y-auto` body — the panel's top rows were cut at the
   * body's edge ("the branch list popover is cut").
   *
   * Requires a `triggerRef`; without one there is nothing to measure and the
   * panel falls back to `ancestor`.
   */
  anchor?: 'ancestor' | 'viewport';
  /** The control the panel hangs off — required by `anchor="viewport"`. */
  triggerRef?: React.RefObject<HTMLElement | null>;
  onSelect: (value: string) => void;
  onClose: () => void;
  /**
   * Dismiss just THIS level, leaving the one that opened it standing.
   *
   * Only a second level is given one, and it is what `ArrowLeft` runs: without
   * it the sole way out of a submenu is `Escape`, which closes the whole picker
   * — so a keyboard user who opened the wrong axis had to reopen the panel and
   * navigate back to where they were.
   */
  onCloseSubmenu?: () => void;
  /** The row that opened this level, named on the back row a replacing level shows. */
  backLabel?: string;
  /**
   * Given only to a second level opened from a menu panel: told whether this
   * level is laid OVER that panel, which it is when no side of it has room (a
   * phone). The parent hides itself while it is, so one panel shows at a time.
   */
  onReplaceParent?: (replacing: boolean) => void;
  /**
   * A picked value is reported and the menu stays open, its levels included, so
   * several settings can be changed in one visit; an `action` row still closes
   * it. Closing is left to Escape, an outside press and the trigger.
   */
  stayOpenOnPick?: boolean;
  labelledBy?: string;
  /** Ties this panel to the row that opened it, via that row's `aria-controls`. */
  id?: string;
  /**
   * Panel overrides — in practice its WIDTH, for a menu that opens inside a
   * container narrower than the default.
   *
   * The default sizing suits the composer, which has the whole window to grow
   * into. The chat sidebar does not: measured at 260px, an options menu sized
   * by its longest row came out 257px wide inside a 235px slot and was clipped
   * by the list's own scroll container. A caller that knows its container caps
   * the panel (`min-w-0 w-[208px]`) and lets the rows truncate, which they already
   * do.
   */
  className?: string;
}): React.JSX.Element | null {
  useReportOverlayOpen(open);
  const [query, setQuery] = React.useState('');
  const [highlight, setHighlight] = React.useState(0);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const searchRef = React.useRef<HTMLInputElement | null>(null);
  /**
   * Set when a left-aligned panel would run off the right of the window, which
   * a chip near the composer's edge — or any chip inside the overflow popover,
   * itself pinned right — otherwise does. Measured rather than guessed: the
   * panel's width depends on its longest row.
   */
  const [flipped, setFlipped] = React.useState(false);
  /**
   * The panel's own height cap, when its full height does not fit in the window.
   *
   * The horizontal axis has been measured since the chip row gained an overflow
   * popover; the vertical one never was, and `max-h-[320px]` on the row list is a cap
   * on the LIST rather than a promise that the panel fits anywhere. So a long
   * list — the branch picker, which has as many rows as the repo has branches —
   * simply extended past the top of the window with nothing to stop it.
   * Reproduced at 900×420 with fourteen branches: a 341px panel sat at
   * `top: -326`, leaving 14 of its pixels on screen ("sometimes popover with
   * branch is cut").
   *
   * Null means "fits, cap nothing" — which is every menu the report is not
   * about, so the common case keeps its natural size.
   */
  const [maxHeight, setMaxHeight] = React.useState<number | null>(null);
  /** Set when the requested vertical side has no room and the other has more. */
  const [flippedVertically, setFlippedVertically] = React.useState(false);
  const opposite = side === 'top' ? 'bottom' : 'top';
  const effectiveSide =
    side === 'right' ? side : flippedVertically ? opposite : side;
  /**
   * The value of the row whose second level is open, or null.
   *
   * The row that opened it is remembered as a plain ref rather than one ref per
   * row: only one submenu is open at a time, and the child needs its trigger's
   * rect for placement. Set from the event's own `currentTarget` at the moment
   * of opening, so it is already there when the child mounts.
   */
  const [submenuFor, setSubmenuFor] = React.useState<string | null>(null);
  /** The submenu, by value, that is laid over this panel instead of beside it. */
  const [replacedBy, setReplacedBy] = React.useState<string | null>(null);
  /** This level is laid over the panel that opened it (see {@link onReplaceParent}). */
  const [replacing, setReplacing] = React.useState(false);
  const handleReplaceParent = useLatestCallback(
    (replace: boolean) => setReplacedBy(replace ? submenuFor : null),
    [submenuFor],
  );
  const submenuTriggerRef = React.useRef<HTMLElement | null>(null);
  /** What the open row's `aria-controls` points at — one panel at a time. */
  const submenuPanelId = React.useId();
  const hover = useRowHoverGrace();
  React.useEffect(() => hover.stop, [submenuFor, hover.stop]);
  /**
   * The `fixed` box for `anchor="viewport"`, measured off the trigger — null in
   * ancestor mode, where the placement is a class rather than a measurement.
   */
  const [box, setBox] = React.useState<React.CSSProperties | null>(null);

  const contextAnchor = React.useContext(MenuAnchorContext);
  /** The trigger an `absolute` panel turned out not to land at; measured instead. */
  const [detached, setDetached] = React.useState(false);
  const foundTriggerRef = React.useRef<HTMLElement | null>(null);
  const measuredTriggerRef = triggerRef ?? foundTriggerRef;
  // A viewport anchor with nothing to measure cannot be honoured, so it degrades
  // to the ancestor placement rather than rendering at the window's origin.
  const floating =
    ((anchor ?? contextAnchor) === 'viewport' && triggerRef !== undefined) ||
    detached;
  useReturnFocus(
    open,
    () =>
      triggerRef?.current ??
      panelRef.current?.parentElement?.querySelector<HTMLElement>(
        '[data-menu-trigger]',
      ),
    () => panelRef.current,
  );
  const refocusPanelRef = React.useRef(false);
  React.useLayoutEffect(() => {
    if (submenuFor === null && refocusPanelRef.current) {
      refocusPanelRef.current = false;
      panelRef.current?.focus({ preventScroll: true });
    }
  }, [submenuFor]);

  // Measured on open, and re-measured while open on scroll or resize: a fixed
  // panel does not travel with its trigger, so without this it sits where the
  // trigger USED to be. `capture`, because the scroll happens on an inner
  // container and scroll events do not bubble.
  React.useLayoutEffect(() => {
    if (!open || !floating) {
      setBox(null);
      return;
    }
    const measure = (): void => {
      const trigger = measuredTriggerRef.current;
      if (!trigger) {
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const zoom = counterZoomStyle(trigger);
      setBox(
        side === 'right'
          ? {
              position: 'fixed',
              // Aligned with the row's own top edge, nudged by the panel's
              // padding so the first child row lines up with its parent.
              top: Math.max(VIEWPORT_MARGIN, rect.top - 5),
              // Right of the panel that holds the row; the placement pass
              // moves it left when the right has no room clear of its panels.
              left: placeRects(trigger).holder.right + TRIGGER_GAP,
              ...zoom,
            }
          : {
              position: 'fixed',
              ...(effectiveSide === 'top'
                ? { bottom: window.innerHeight - rect.top + TRIGGER_GAP }
                : { top: rect.bottom + TRIGGER_GAP }),
              ...(align === 'end'
                ? { right: window.innerWidth - rect.right }
                : { left: rect.left }),
              ...zoom,
            },
      );
    };
    measure();
    return followTrigger(
      () => panelRef.current,
      measure,
      () => measuredTriggerRef.current,
    );
  }, [open, floating, side, effectiveSide, align, measuredTriggerRef]);

  // The top layer, so no transform or stacking context above the trigger can
  // move or cover a floating panel. Declared before the pass that measures it.
  React.useLayoutEffect(() => {
    if (box !== null && panelRef.current !== null) {
      showInTopLayer(panelRef.current);
    }
  }, [box]);

  React.useLayoutEffect(() => {
    if (!open) {
      setFlipped(false);
      setMaxHeight(null);
      setFlippedVertically(false);
      setDetached(false);
      return;
    }
    const panel = panelRef.current;
    if (!panel) {
      return;
    }
    // A floating panel is placed in TWO commits, and in the first it still sits
    // where the ancestor classes put it. The horizontal correction re-runs on
    // `box` and settles; the height cap does not, so a measurement taken before
    // placement would stay until close.
    if (floating && box === null) {
      return;
    }
    if (!floating && side !== 'right') {
      const trigger =
        triggerRef?.current ??
        panel.parentElement?.querySelector<HTMLElement>('[data-menu-trigger]');
      const container = panel.offsetParent;
      if (
        trigger &&
        container &&
        !hangsOff(
          container.getBoundingClientRect(),
          trigger.getBoundingClientRect(),
          effectiveSide === 'top' ? 'top' : 'bottom',
        )
      ) {
        foundTriggerRef.current = trigger;
        setDetached(true);
        return;
      }
    }
    // The panel's NATURAL size is what every decision below is made on: a cap
    // left in place would make a panel that now fits look as short as it was.
    const rect = uncappedRect(panel);
    const floatingSubmenu = side === 'right' && floating;
    if (!floatingSubmenu && rect.right > window.innerWidth) {
      // A floating panel is placed by an inline offset, so it is corrected by
      // one — pulled back by exactly its overflow. The class-based flip below
      // only reaches the ancestor mode, where `right-0` is a real placement.
      if (floating) {
        setBox((current) => {
          if (current === null || current.left === undefined) {
            return current;
          }
          const corrected = Math.max(
            VIEWPORT_MARGIN,
            rect.left - (rect.right - window.innerWidth) - VIEWPORT_MARGIN,
          );
          // The SAME object when nothing moves, so a panel that cannot be
          // pulled back any further settles instead of correcting for ever.
          return corrected === current.left
            ? current
            : { ...current, left: corrected };
        });
      } else {
        setFlipped(true);
      }
    }
    if (
      !floatingSubmenu &&
      floating &&
      rect.width > 0 &&
      rect.left < VIEWPORT_MARGIN
    ) {
      setBox((current) => {
        if (current === null || typeof current.right !== 'number') {
          return current;
        }
        const corrected = Math.max(
          VIEWPORT_MARGIN,
          Math.min(
            current.right,
            window.innerWidth - VIEWPORT_MARGIN - rect.width,
          ),
        );
        return corrected === current.right
          ? current
          : { ...current, right: corrected };
      });
    }
    if (side === 'right') {
      const trigger = measuredTriggerRef.current;
      if (floatingSubmenu && box !== null && trigger) {
        // A submenu pins its top to the row that opened it, so it moves up
        // before it shrinks: a shifted panel still sits beside its row, a
        // shortened one drops choices. Its side is settled on the same pass,
        // so it never lands over a panel it came from.
        const overhang = rect.bottom - (panelFloor() - VIEWPORT_MARGIN);
        const currentTop =
          typeof box.top === 'number' ? box.top : VIEWPORT_MARGIN;
        const top =
          overhang > 0
            ? Math.max(VIEWPORT_MARGIN, currentTop - overhang)
            : currentTop;
        const rects = placeRects(trigger);
        const beside = submenuLeft(rects, rect.width, top, top + rect.height);
        const replace = !beside.clear && onReplaceParent !== undefined;
        const nextTop = replace
          ? Math.max(
              VIEWPORT_MARGIN,
              Math.min(
                rects.holder.top,
                panelFloor() - VIEWPORT_MARGIN - rect.height,
              ),
            )
          : top;
        const left = replace
          ? replacingLeft(rects, rect.width, nextTop, nextTop + rect.height)
          : beside.left;
        if (replace !== replacing) {
          setReplacing(replace);
          onReplaceParent?.(replace);
        }
        if (nextTop !== box.top || left !== box.left) {
          setBox({ ...box, left, top: nextTop });
          return;
        }
      }
      const room = panelFloor() - VIEWPORT_MARGIN - rect.top;
      setMaxHeight(rect.height > room ? Math.max(0, room) : null);
      return;
    }
    // Above or below, decided on the room around the TRIGGER: keep the
    // requested side if the panel fits there, flip only to a side with more
    // room, and cap what fits on neither.
    const anchorRect = (
      measuredTriggerRef.current ?? panel.parentElement
    )?.getBoundingClientRect();
    if (!anchorRect) {
      return;
    }
    const roomAbove = anchorRect.top - TRIGGER_GAP - VIEWPORT_MARGIN;
    const roomBelow =
      panelFloor() - anchorRect.bottom - TRIGGER_GAP - VIEWPORT_MARGIN;
    const requestedRoom = side === 'top' ? roomAbove : roomBelow;
    const otherRoom = side === 'top' ? roomBelow : roomAbove;
    const flip = rect.height > requestedRoom && otherRoom > requestedRoom;
    const room = flip ? otherRoom : requestedRoom;
    setFlippedVertically(flip);
    setMaxHeight(rect.height > room ? Math.max(0, room) : null);
  }, [
    open,
    side,
    floating,
    box,
    triggerRef,
    measuredTriggerRef,
    effectiveSide,
    align,
    flipped,
    replacing,
    onReplaceParent,
  ]);

  // A fresh open is a fresh search — a stale filter would hide the very rows
  // the user just reopened the menu to see. Focus moves into the menu either
  // way: to the search field when there is one, else to the panel itself, or
  // the arrow keys would have nothing listening.
  React.useEffect(() => {
    if (open) {
      setQuery('');
      setHighlight(0);
      (searchRef.current ?? panelRef.current)?.focus({ preventScroll: true });
    } else {
      setSubmenuFor(null);
    }
  }, [open]);

  const visible = React.useMemo(
    () => matchingGroups(groups, query),
    [groups, query],
  );

  const selectable = React.useMemo(() => flatten(visible), [visible]);

  // Keep the highlight on a row that still exists as the filter narrows.
  React.useEffect(() => {
    setHighlight((current) =>
      Math.min(current, Math.max(selectable.length - 1, 0)),
    );
  }, [selectable.length]);

  // Close on any click that lands outside the panel AND outside the trigger —
  // the trigger owns its own toggle, so swallowing its clicks here would make
  // a second press reopen a menu the toggle had just closed.
  React.useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent): void => {
      const panel = panelRef.current;
      const target = event.target as Node | null;
      if (
        panel &&
        target &&
        !panel.contains(target) &&
        !isInModalAbove(panel, target)
      ) {
        // The caller's own ref when it gave one — a floating panel may not sit
        // beside its trigger in the DOM, and `parentElement` is a guess that
        // finds the first chip of whatever wrapper it lands in.
        const trigger =
          triggerRef?.current ??
          panel.parentElement?.querySelector('[data-menu-trigger]');
        if (!trigger?.contains(target)) {
          onClose();
        }
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    const stopFrameFocus = closeOnFrameFocus(panelRef, onClose);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      stopFrameFocus();
    };
  }, [open, onClose, triggerRef]);

  if (!open) {
    return null;
  }

  const commit = (item: MenuItem): void => {
    if (item.disabled || item.busy) {
      return;
    }
    // A row with a second level OPENS rather than chooses — it has no value of
    // its own to commit.
    if (item.submenu) {
      setSubmenuFor(item.value);
      return;
    }
    onSelect(item.value);
    if (!stayOpenOnPick || item.action === true || item.closesMenu === true) {
      onClose();
    }
  };

  /**
   * A submenu could open beside this panel. Without room it is laid over the
   * panel instead, so it must open on a press, never on hover: on a touch
   * screen the hover comes from the same tap, and the panel opened under the
   * finger would take that tap's click.
   */
  const roomBeside = (): boolean => {
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) {
      return true;
    }
    const need = PANEL_MIN_WIDTH + TRIGGER_GAP + VIEWPORT_MARGIN;
    return window.innerWidth - rect.right >= need || rect.left >= need;
  };

  const hoverRow = (index: number, item: MenuItem, row: HTMLElement): void => {
    setHighlight(index);
    if (item.submenu && !roomBeside()) {
      return;
    }
    if (item.submenu) {
      submenuTriggerRef.current = row;
      setSubmenuFor(item.value);
    } else {
      setSubmenuFor(null);
    }
  };

  /** The row whose second level is open, looked up across every group. */
  const submenuItem =
    submenuFor === null
      ? null
      : (groups
          .flatMap((group) => group.items)
          .find((item) => item.value === submenuFor && item.submenu) ?? null);

  const onKeyDown = (event: React.KeyboardEvent): void => {
    /**
     * Consume this key here and nowhere above.
     *
     * Scoped to the keys the panel actually handles, never the whole event
     * stream: the second level renders INSIDE the first, so an arrow press that
     * bubbled moved BOTH highlights — but this panel is also inside whatever
     * opened it, and stopping every key there costs the ancestors their own.
     * `Dialog` traps Tab on its card and closes on Escape from a `document`
     * listener, and `App` binds ⌥⌘L on `window`; React's `stopPropagation`
     * stops the NATIVE event at its root container, which is below all three.
     * So a blanket stop let Tab escape the modal focus trap for as long as any
     * picker was open.
     */
    const consume = (): void => {
      event.preventDefault();
      event.stopPropagation();
    };
    // Back out of this level, keeping the one that opened it — the second level
    // is the only one placed to the `right`, so that placement is what says
    // there is a level to go back to.
    //
    // Not while the caret is in the search field: Left and Right are caret keys
    // there, and the one submenu that HAS a field is the model list, whose 34
    // rows are what the field exists for — so backing out on ArrowLeft would
    // discard a half-typed query instead of moving the caret one character.
    if (
      event.key === 'ArrowLeft' &&
      onCloseSubmenu &&
      !(event.target instanceof HTMLInputElement)
    ) {
      consume();
      onCloseSubmenu();
      return;
    }
    if (event.key === 'Escape') {
      consume();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      consume();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setHighlight((current) => {
        if (selectable.length === 0) {
          return 0;
        }
        return (current + step + selectable.length) % selectable.length;
      });
      return;
    }
    if (event.key === 'Enter') {
      consume();
      const item = selectable[highlight];
      if (item) {
        if (item.submenu) {
          const row = panelRef.current
            ?.querySelector('[role="listbox"]')
            ?.querySelectorAll<HTMLElement>('[role="option"]')[highlight];
          if (row) {
            submenuTriggerRef.current = row;
          }
        }
        commit(item);
      }
    }
  };

  return (
    <div
      ref={panelRef}
      id={id}
      popover={box === null ? undefined : 'manual'}
      // The panel and its listbox are two elements (see the rows container
      // below), so what carries the surface and the placement needs a hook of
      // its own — `[role="listbox"]` now finds the rows, which have neither.
      data-slot="menu-panel"
      data-covers-browser=""
      tabIndex={-1}
      onKeyDown={onKeyDown}
      // Both are MEASUREMENTS, so both are inline: the height cap when the
      // panel did not fit, and the floating box when it is escaping a clip.
      style={{
        ...box,
        ...(maxHeight === null ? undefined : { maxHeight }),
      }}
      className={cn(
        // The shared floating surface, plus this panel's own sizing. No
        // vertical padding: a row's highlight runs to the panel edge, where
        // `overflow-hidden` lets the corner radius clip it. Padding would leave
        // a bare strip above the first row and below the last.
        popoverSurface,
        // `flex flex-col` is what makes the cap above reach the row list: the
        // search field keeps its height and the list takes what is left. As a
        // plain block the capped panel would simply clip its own rows, hiding
        // them with no way to scroll to them.
        // `w-max` is what makes the panel size to its LONGEST ROW; the two
        // bounds either side of it are the floor and the ceiling, not the
        // width. Without it the panel took its shrink-to-fit width and landed
        // exactly on `min-w-[224px]` whatever its rows said — the intrinsic
        // contribution never reaching it through the row list — so every label
        // truncated inside a panel with room to spare. MEASURED in the running
        // app at this repo's 15px root: the composer's model-settings panel
        // 210px wide with `Approval` clipped to `Appro…` (55px of text in a
        // 50px box), against 216px and nothing clipped once the panel asks for
        // its content. REPORTED as "оно должно влезать".
        //
        // `max-w-[384px]` still caps it and the rows still carry `min-w-0 truncate`,
        // so a genuinely long label truncates exactly as before — and a caller
        // that pins a width for a narrow container (`min-w-0 w-[208px]`, the chat
        // sidebar) still wins, its class landing after this one.
        // No focus ring on the PANEL. It is focused on every open so the arrow
        // keys have a listener (see the effect above), and the browser draws
        // the base layer's `outline-ring/50` around the whole box for it —
        // caramel, at full radius, on a menu the user opened by HOVERING.
        // REPORTED as a border to drop, over a dark-theme screenshot where that
        // ring was by some way the loudest thing on screen; on the light theme
        // it is the same ring against a warmer ground.
        //
        // Dropping it costs no keyboard affordance, which is the only reason
        // this is a deletion rather than a retint: the panel is a container
        // that focus lands on to receive keys, and the keyboard indicator is
        // the HIGHLIGHTED ROW (`bg-accent`, set to row 0 on open) — so a ring
        // around the box was a second, louder indicator of the same thing.
        // `Dialog`'s card carries `outline-none` for exactly this reason and
        // this panel simply never got it.
        'flex w-max min-w-[224px] max-w-[min(384px,calc(100vw-16px))] flex-col overflow-hidden outline-none',
        submenuFor !== null && replacedBy === submenuFor && 'invisible',
        replacing && 'visible',
        // The placement utilities are `absolute` offsets and belong to the
        // ancestor mode alone; the floating box above carries its own.
        box === null &&
          (effectiveSide === 'top'
            ? 'bottom-full mb-[6px]'
            : 'top-full mt-[6px]'),
        box === null && (align === 'start' && !flipped ? 'left-0' : 'right-0'),
        box !== null && TOP_LAYER_PANEL,
        className,
      )}>
      {replacing && onCloseSubmenu ? (
        <div className="shrink-0 border-b border-border p-[4px]">
          <button
            type="button"
            data-slot="menu-back"
            className="flex min-h-menu-item w-full cursor-pointer items-center gap-[9px] rounded-lg px-[9px] py-[4px] text-left text-[13px] font-normal text-muted-foreground transition-colors duration-fast ease-standard hover:bg-accent hover:text-accent-foreground max-sm:min-h-touch"
            onClick={onCloseSubmenu}>
            <ChevronLeft
              aria-hidden="true"
              className="size-[14px] shrink-0 text-hint"
            />
            <span className="min-w-0 flex-1 truncate">
              {backLabel ?? 'Back'}
            </span>
          </button>
        </div>
      ) : null}
      {searchPlaceholder !== undefined ? (
        <div className="shrink-0 border-b border-border px-[12px] py-[6px]">
          <input
            ref={searchRef}
            value={query}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full bg-transparent py-[4px] text-[13px] text-foreground outline-none placeholder:text-hint max-sm:text-[16px]"
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlight(0);
            }}
          />
        </div>
      ) : null}
      {/* The LISTBOX is this rows container, not the panel around it: a
          `listbox` may own only `option`/`group` children, and the panel also
          holds the search field and — the case that broke it — the second
          level, itself a listbox. Nested, a screen reader computes the wrong
          set size for the outer list and may not expose the inner one at all.
          `min-h-0` is what lets a flex CHILD shrink below its content height —
          without it the list keeps its full size and the capped panel clips
          instead of scrolling. `max-h-[320px]` stays as the cap for a panel that
          fits: a menu is a picker, not a page. A phone's 44px rows keep the
          room the desktop's ten 30px rows have: eleven of them. */}
      <div
        role="listbox"
        aria-labelledby={labelledBy}
        className={cn(
          'min-h-0 flex-1 overflow-y-auto p-[4px]',
          !whole && 'max-h-[320px] max-sm:max-h-[calc(var(--touch-height)*11)]',
        )}>
        {selectable.length === 0 ? (
          <p className="px-[9px] py-[8px] text-[13px] text-muted-foreground">
            {emptyLabel}
          </p>
        ) : (
          visible.map((group, groupIndex) => {
            // Where this group's first row sits in the flat list the highlight
            // indexes into. Derived per render from the map arguments rather
            // than carried in a counter across the whole tree: a `let` in the
            // component body is ONE binding shared by every row's handlers, so
            // each `onMouseEnter` closure would read its final value and hover
            // would highlight the last row no matter which one the cursor was
            // over.
            const offset = visible
              .slice(0, groupIndex)
              .reduce((total, previous) => total + previous.items.length, 0);
            return (
              <div
                key={group.label ?? `group-${groupIndex}`}
                data-slot="menu-group"
                // A HAIRLINE between blocks rather than a full border on the
                // block itself: with the rows inset, an edge-to-edge rule cut
                // across the padding and made the panel look like two stacked
                // boxes.
                className={cn(
                  // Faint, to match the panel's own softened edge: at /70 the
                  // rule was heavier than the border around it and cut a
                  // four-row menu into two stacked boxes.
                  groupIndex > 0 && 'mt-[4px] border-t border-border pt-[4px]',
                )}>
                {group.label !== undefined ? (
                  // A micro-label, not a banner. `tracking-wide` over 11px
                  // uppercase stretched "START FROM A CONFIGURATION" across the
                  // full width of a four-row menu, where it outweighed every
                  // row under it — the loudest thing on a surface whose whole
                  // job is the rows.
                  <p
                    data-slot="menu-group-heading"
                    className="px-[9px] pb-[4px] pt-[6px] text-[12px]/[16px] text-hint">
                    {group.label}
                  </p>
                ) : null}
                {group.note !== undefined ? (
                  <p
                    data-slot="menu-group-note"
                    className="px-[9px] pb-[6px] pt-[2px] text-[12px] leading-snug text-muted-foreground">
                    {group.note}
                  </p>
                ) : null}
                {group.items.map((item, itemIndex) => {
                  const index = offset + itemIndex;
                  const active = index === highlight;
                  const selected =
                    item.checked ?? (!item.action && item.value === value);
                  return (
                    <button
                      key={item.value}
                      type="button"
                      role="option"
                      title={item.title}
                      // A row that OPENS a level is not a choice, so it carries
                      // no `aria-selected` — it advertises the panel behind it
                      // instead.
                      {...(item.submenu
                        ? {
                            'aria-haspopup': 'listbox' as const,
                            'aria-expanded': submenuFor === item.value,
                            ...(submenuFor === item.value
                              ? { 'aria-controls': submenuPanelId }
                              : {}),
                          }
                        : { 'aria-selected': selected })}
                      disabled={item.disabled}
                      aria-disabled={item.busy || undefined}
                      className={cn(
                        'flex min-h-menu-item w-full cursor-pointer items-center gap-[9px] rounded-lg px-[9px] py-[4px] text-left text-[13px] font-normal text-foreground transition-colors duration-fast ease-standard max-sm:min-h-touch',
                        // The colour rides a border on the row's own box, so
                        // it needs no element and no layout of its own. The
                        // left padding is reduced by exactly the border's width
                        // — otherwise a coloured row's label sits 2px right of
                        // its uncoloured neighbours', which on a list where
                        // only some rows are named reads as two indents.
                        item.accent !== undefined &&
                          cn(
                            'rounded-l-none border-l-2 pl-[7px]',
                            PALETTE_BORDER_CLASS[item.accent],
                          ),
                        '[&>svg]:size-[14px] [&>svg]:shrink-0 [&>svg]:text-muted-foreground',
                        item.tone === 'destructive' &&
                          'text-destructive [&>svg]:text-destructive',
                        active &&
                          !item.disabled &&
                          !item.busy &&
                          (item.tone === 'destructive'
                            ? 'bg-destructive-soft'
                            : 'bg-accent text-accent-foreground'),
                        (item.disabled || item.busy) &&
                          'cursor-not-allowed text-hint [&>svg]:text-hint',
                      )}
                      onMouseEnter={(event) => {
                        const row = event.currentTarget;
                        hover.enterRow(
                          pointOf(event),
                          row,
                          item.value,
                          submenuFor,
                          () => hoverRow(index, item, row),
                        );
                      }}
                      onMouseLeave={(event) =>
                        hover.leaveRow(
                          event.nativeEvent,
                          event.currentTarget,
                          item.value,
                          submenuFor,
                          document.getElementById(submenuPanelId),
                          () => undefined,
                        )
                      }
                      onClick={(event) => {
                        submenuTriggerRef.current = event.currentTarget;
                        commit(item);
                      }}>
                      {item.busy && item.icon !== undefined ? (
                        <Spinner className="size-[14px]" />
                      ) : (
                        item.icon
                      )}
                      {/* A column so a sub-label stacks under the label rather
                          than beside it. `items-center` on the row then centres
                          the glyph, the hint and the mark against the pair,
                          which is what keeps a two-line row from hanging its
                          icon at the top. */}
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span
                          data-slot="menu-item-label"
                          className={item.wrap ? 'break-words' : 'truncate'}>
                          {item.label}
                        </span>
                        {item.subLabel === undefined ? null : (
                          <span
                            data-slot="menu-item-sublabel"
                            className={cn(
                              'truncate text-[12px]/[16px]',
                              item.subTone === 'attention'
                                ? 'text-attention'
                                : 'text-hint',
                            )}>
                            {item.subLabel}
                          </span>
                        )}
                      </span>
                      {item.hint !== undefined ? (
                        <span
                          data-slot="menu-item-hint"
                          className={cn(
                            'shrink-0 text-[12px]/[16px]',
                            rowHintInk(item.disabled),
                          )}>
                          {item.hint}
                        </span>
                      ) : null}
                      {item.shortcut !== undefined ? (
                        <Kbd data-slot="menu-item-shortcut">
                          {item.shortcut}
                        </Kbd>
                      ) : null}
                      {item.submenu ? (
                        <ChevronRight
                          aria-hidden="true"
                          className="size-[14px] shrink-0 text-hint"
                        />
                      ) : selected ? (
                        <Check className="size-[14px] shrink-0 text-hint" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            );
          })
        )}
      </div>
      {foot === undefined ? null : (
        <div
          data-slot="menu-foot"
          className="shrink-0 border-t border-border px-[13px] py-[8px] text-[12px] leading-[1.5] break-words text-muted-foreground">
          {foot}
        </div>
      )}
      {/* The second level, rendered INSIDE this panel's DOM and OUTSIDE its
          listbox. Inside the panel because the outside-click guard above asks
          `panel.contains(target)`, so a click in the child must be a descendant
          or choosing a value would close the menu under itself; outside the
          listbox because that role admits no listbox child. `position: fixed`
          still escapes this panel's own scroller, so being a descendant costs
          no clipping. */}
      {submenuItem ? (
        <Menu
          open
          // ONE PANEL PER ROW. Without the key React reconciles the same
          // element at the same position, so moving the pointer from one
          // submenu row to the next KEEPS the previous panel's state while
          // swapping its content — and every part of that state is a fact
          // about the panel that is gone. The placement is measured in effects
          // keyed on `open`/`side`/`box` and on a trigger held in a mutable
          // REF, none of which changes when only `groups` does, so nothing
          // re-measures: REPORTED as "popover is cut", and measured in the
          // running app on the composer's model-settings menu — Model's
          // five-row submenu placed at `top: 714` in a 920px window, then
          // Effort's seven-row panel drawn at that same top, ending 30px past
          // the window's edge. The search field is the same defect wearing a
          // different face: `zzz` typed into Model's submenu filtered EFFORT's
          // rows on the next hover, so the panel read `No matches` about a list
          // with no search field to clear.
          key={submenuItem.value}
          id={submenuPanelId}
          groups={submenuItem.submenu ?? []}
          searchPlaceholder={submenuItem.submenuSearchPlaceholder}
          backLabel={submenuItem.label}
          onReplaceParent={handleReplaceParent}
          stayOpenOnPick={stayOpenOnPick}
          side="right"
          anchor="viewport"
          triggerRef={submenuTriggerRef}
          // Straight through to the root's caller: a value chosen two levels
          // down is still the one value this menu was opened to pick.
          onSelect={onSelect}
          onClose={onClose}
          onCloseSubmenu={() => {
            // Focused once this panel is shown again: laid over on a phone, it
            // is `invisible` until the submenu is gone and cannot take focus.
            refocusPanelRef.current = true;
            setSubmenuFor(null);
          }}
        />
      ) : null}
    </div>
  );
}
