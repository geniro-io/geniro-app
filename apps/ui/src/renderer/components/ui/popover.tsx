import * as React from 'react';
import { flushSync } from 'react-dom';

import { useReportOverlayOpen } from '../browser-occlusion';
import { mediaMatches } from '../use-media-query';
import { narrowViewportQuery } from '../use-narrow-viewport';
import { counterZoomStyle } from './css-zoom';
import { pushEscapeLayer } from './escape-layers';
import { tabStops } from './focus-trap';
import { closeOnFrameFocus } from './frame-focus';
import { swallowHeldKey } from './held-key';
import { pointerWasLastInput } from './last-input';
import { MenuAnchorContext } from './menu-anchor';
import { isInModalAbove } from './modal-above';
import {
  followTrigger,
  panelFloor,
  typingWindow,
  uncappedRect,
} from './panel-placement';
import {
  focusHomeIfLost,
  focusOnNothing,
  useReturnFocus,
} from './return-focus';
import { showInTopLayer, TOP_LAYER_PANEL } from './top-layer';
import { cn } from './utils';

/**
 * The floating surface every anchored panel is drawn on — the dropdown `Menu`
 * and the {@link Popover} below. One source, so elevation, radius and border
 * cannot drift between two things the user reads as the same object.
 *
 * Deliberately WITHOUT `overflow-hidden`: a menu opened from a control inside a
 * popover has to escape it. `Menu` adds the clip itself, because its rows run
 * to the panel edge and need the radius to cut them.
 */
/*
  ELEVATED, not outlined. Reported against the `+` menu as "this border on the
  menu looks very strange… not so crude": at full-strength `border-border`
  over the barely-there `shadow-panel-md`, the border was the strongest line on
  screen and the panel read as a wireframe rectangle drawn on the page rather
  than a surface hanging above it. The fix is to swap which one does the work —
  a hairline at 60% and a real two-layer float (`shadow-panel-lg`). The border
  stays because the palette is warm near-white on warm near-white and a shadow
  alone leaves the top edge, which no shadow reaches, undefined.
*/
export const popoverSurface =
  'absolute z-50 animate-fade-in rounded-card border border-border bg-card shadow-panel-lg';

export const POPOVER_PANEL_SELECTOR = '[data-slot="popover-panel"]';

/**
 * The gap between a trigger and the panel it opens.
 *
 * It belongs to NEITHER, which is why `HoverPopover` delays its close: the
 * pointer crosses 6px that are not the trigger and not yet the panel.
 */
const GAP_PX = 6;

/** The width a panel to the left of its trigger is taken to need before it is measured. */
const SIDE_PANEL_PX = 320;

/** How close to the window edge a panel may come before it is pushed back. */
const EDGE_MARGIN_PX = 8;

/** Each side's margin of a panel laid across a phone-width window. */
const PHONE_EDGE_PX = 12;

/**
 * A phone-width panel spans the window between equal margins whatever width
 * its caller asked for: anchored to a trigger at one edge, a fixed width
 * leaves a lopsided gap at the other. A phone held sideways is wider than the
 * breakpoint, so the side safe areas are zero wherever this applies.
 */
const PHONE_ACROSS: React.CSSProperties = {
  left: PHONE_EDGE_PX,
  right: PHONE_EDGE_PX,
  width: 'auto',
  maxWidth: 'none',
};

/**
 * The floor under a flipped panel's `max-height`.
 *
 * A trigger pinned against an edge can leave a side with almost nothing, and
 * clamping to that produces a panel a few pixels tall — less readable than one
 * that overhangs slightly and scrolls. Reaching this means the window is too
 * short for the content either way.
 */
const MIN_PANEL_PX = 120;

/** The other side. */
function flip(side: 'top' | 'bottom'): 'top' | 'bottom' {
  return side === 'top' ? 'bottom' : 'top';
}

/**
 * Keep an offset inside the window: never under the margin, never so far that
 * the panel's far edge crosses the other one.
 *
 * `max` LAST, so a panel wider than the window keeps its near edge on screen
 * rather than being pushed off the opposite side to satisfy a bound it cannot
 * meet.
 */
function clamp(offset: number, ceiling: number): number {
  return Math.max(
    EDGE_MARGIN_PX,
    Math.min(offset, Math.max(EDGE_MARGIN_PX, ceiling)),
  );
}

/**
 * An anchored panel holding ARBITRARY content, for the cases `Menu` cannot
 * serve — it renders a list of values, and the composer's overflow needs the
 * real controls (each with its own menu) rather than rows describing them.
 *
 * Positioned against the nearest positioned ancestor, like `Menu`, so the
 * caller decides what it hangs off. Closes on Escape and on a pointer press
 * outside itself; a press on the trigger is left alone, since the trigger owns
 * its own toggle and swallowing it here would make a second press reopen what
 * the toggle had just closed.
 */
export function Popover({
  open,
  onClose,
  triggerRef,
  side: asked = 'top',
  sideGap = GAP_PX,
  align = 'start',
  anchor = 'ancestor',
  label,
  className,
  panelTabIndex,
  focusInside = false,
  contentScrolls = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /**
   * The control that toggles this panel. Passed as a ref rather than found by
   * selector: the panel's ancestor holds several `[data-menu-trigger]`s (every
   * chip is one), and closing on a press meant for the toggle would fight it —
   * the press would close the panel and the click would reopen it.
   *
   * REQUIRED for `anchor="viewport"`, which has nothing else to measure from.
   */
  triggerRef?: React.RefObject<HTMLElement | null>;
  /**
   * `left` stands the panel beside its trigger, level with it, on a window with
   * room there for it, and under it elsewhere; it needs `anchor="viewport"`.
   */
  side?: 'top' | 'bottom' | 'left';
  /** The gap to a panel on the `left`, for a trigger inset in the surface the panel stands beside. */
  sideGap?: number;
  align?: 'start' | 'end';
  /**
   * What the panel is positioned against.
   *
   * `ancestor` (the default) is absolute placement inside the nearest positioned
   * ancestor — right for a panel whose trigger sits in open layout.
   *
   * `viewport` measures the trigger and places the panel `fixed`, which is the
   * ONLY way out of a clipping ancestor: a trigger inside a scroll container
   * (`overflow: auto`) has its panel cut at that container's edge, and
   * `overflow-x: visible` cannot be restored on a box that scrolls vertically —
   * CSS forces both axes to be non-visible together. Measured in the agents
   * panel: a 390px panel hanging off a button at x=1354 was clipped at the
   * thread list's left edge (x=1121), so the first 233px — the whole first half
   * of the sentence, and of the copyable `--resume` command line — rendered
   * off-surface. `Dialog` escapes the same way, for the same reason.
   *
   * The panel is also shown in the top layer (`popover="manual"`), so no
   * stacking context above the trigger can paint over it.
   */
  anchor?: 'ancestor' | 'viewport';
  /** `-1` keeps a panel that scrolls from being a Tab stop of its own; its controls stay reachable. */
  panelTabIndex?: number;
  /**
   * Take focus into the panel, onto its first control, when the control that
   * opened it was focused by the keyboard (it matches `:focus-visible`): a
   * panel that leaves focus on its trigger makes the keyboard walk the page
   * behind it to reach what it just opened. A press or a tap leaves focus
   * where it was. Closing gives focus back to the opener either way. The key
   * that opened it, still held, does not repeat onto that control — Enter held
   * on the opener would otherwise press a switch as it arrives.
   *
   * Off by default: a panel opened by hover, or by a trigger's own focus
   * (`HoverPopover`), must not pull focus off that trigger.
   */
  focusInside?: boolean;
  /**
   * The content holds the scroller (`min-h-0 overflow-y-auto`) and the panel, a
   * column, clips nothing on either axis (`popover` elements scroll by the
   * browser's own style): Chromium starts a scroll clipped by rounded corners
   * only once the main thread answers, and a working chat keeps that busy.
   */
  contentScrolls?: boolean;
  /** Accessible name for the panel. */
  label: string;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const side = asked === 'left' ? 'bottom' : asked;
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  /**
   * The mounted panel, as STATE rather than only a ref, so measuring can
   * re-run once it exists.
   *
   * Placement is two passes and has to be: the panel is not rendered until the
   * trigger has been measured (see the hold below), so the first pass cannot
   * know how tall it is. The second pass, which this dependency schedules, is
   * the one that can flip it.
   */
  const [panelEl, setPanelEl] = React.useState<HTMLDivElement | null>(null);
  const [box, setBox] = React.useState<React.CSSProperties | null>(null);

  // Measured on open, and re-measured while open on scroll or resize — a fixed
  // panel does not travel with its trigger, so without this it would sit where
  // the trigger USED to be. `capture` because the scroll happens on an inner
  // container and scroll events do not bubble.
  React.useEffect(() => {
    if (!open || anchor !== 'viewport') {
      setBox(null);
      return;
    }
    const measure = (): void => {
      const trigger = triggerRef?.current;
      if (!trigger) {
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const panel = panelEl === null ? null : uncappedRect(panelEl);
      const height = panel?.height ?? 0;
      const width = panel?.width ?? 0;
      const phone = mediaMatches(narrowViewportQuery());
      if (
        asked === 'left' &&
        !phone &&
        rect.left - sideGap - EDGE_MARGIN_PX >= (width || SIDE_PANEL_PX)
      ) {
        const bottom = panelFloor() - EDGE_MARGIN_PX;
        setBox({
          position: 'fixed',
          right: window.innerWidth - rect.left + sideGap,
          top: clamp(rect.top, bottom - height),
          maxHeight: bottom - EDGE_MARGIN_PX,
          overflowY: 'auto',
          ...counterZoomStyle(trigger),
        });
        return;
      }
      const typing =
        phone && panelEl?.contains(document.activeElement) === true
          ? typingWindow()
          : null;
      const triggerTop = rect.top + (typing?.shift ?? 0);
      const triggerBottom = rect.bottom + (typing?.shift ?? 0);
      // Where the panel starts on each side: beside the trigger, or at the
      // window's edge while the trigger is out of the window.
      const seenTop = typing?.top ?? 0;
      const seenBottom = typing?.bottom ?? panelFloor();
      const under = Math.max(triggerBottom + GAP_PX, seenTop + EDGE_MARGIN_PX);
      const over = Math.min(triggerTop - GAP_PX, seenBottom - EDGE_MARGIN_PX);
      const below = seenBottom - under - EDGE_MARGIN_PX;
      const above = over - seenTop - EDGE_MARGIN_PX;
      // FLIP rather than let it run off the edge. REPORTED as "этот поповер
      // иногда заезжает за пределы окна видимого", against a group's options
      // opened on the last row of the sidebar: the panel is `fixed` precisely
      // so no ancestor can clip it, which also means no ancestor can stop it.
      // The requested side is kept whenever it fits, so a panel that has room
      // never moves; the other side is taken only when it has more.
      const wanted = side === 'top' ? above : below;
      const other = side === 'top' ? below : above;
      // An UNMEASURED panel (the first pass, before it mounts) keeps the
      // requested side. `height === 0` is not "fits in no space" — it is "we
      // do not know yet", and flipping on it would move every panel on the
      // frame before the one that could tell.
      const fits = height === 0 || height <= wanted;
      const placed = !fits && other > wanted ? flip(side) : side;
      const room = placed === 'top' ? above : below;
      // A panel typed in lets go of a trigger the keyboard leaves no room
      // beside, and takes all of the window still seen.
      const loose =
        typing !== null &&
        (height > Math.max(above, below) ||
          triggerTop > typing.bottom ||
          triggerBottom < typing.top);
      // A panel too tall for EITHER side scrolls inside itself rather than
      // overflowing — the last resort, and the reason this is a max rather
      // than a height.
      const maxHeight = loose
        ? typing.bottom - typing.top - 2 * EDGE_MARGIN_PX
        : Math.max(MIN_PANEL_PX, room);
      // The same clamp across, and each alignment keeps its OWN edge pinned:
      // swapping `end` to a computed `left` would make the panel paint at the
      // trigger's right edge on the first pass (width is 0 until it mounts)
      // and jump left on the second — the very flicker the hold below exists
      // to prevent.
      const across = phone
        ? PHONE_ACROSS
        : align === 'end'
          ? {
              right: clamp(
                window.innerWidth - rect.right,
                window.innerWidth - width - EDGE_MARGIN_PX,
              ),
            }
          : {
              left: clamp(
                rect.left,
                window.innerWidth - width - EDGE_MARGIN_PX,
              ),
            };
      setBox({
        position: 'fixed',
        ...(typing !== null && (loose || placed === 'top')
          ? {
              top: loose ? typing.bottom - EDGE_MARGIN_PX : over,
              translate: '0 -100%',
            }
          : placed === 'top'
            ? { bottom: window.innerHeight - over }
            : { top: under }),
        ...across,
        maxHeight,
        overflowY: 'auto',
        ...counterZoomStyle(trigger),
      });
    };
    measure();
    const stopFollowing = followTrigger(
      () => panelRef.current,
      measure,
      () => triggerRef?.current,
    );
    // iOS lays its keyboard over the window, which itself never resizes. Drawn
    // in the frame the keyboard takes, not in the one after it.
    const follow = (): void => flushSync(measure);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', follow);
    viewport?.addEventListener('scroll', follow);
    return () => {
      stopFollowing();
      viewport?.removeEventListener('resize', follow);
      viewport?.removeEventListener('scroll', follow);
    };
  }, [open, anchor, asked, side, sideGap, align, triggerRef, panelEl]);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent): void => {
      const panel = panelRef.current;
      const target = event.target as Node | null;
      if (
        !panel ||
        !target ||
        panel.contains(target) ||
        isInModalAbove(panel, target)
      ) {
        return;
      }
      if (!triggerRef?.current?.contains(target)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    const stopFrameFocus = closeOnFrameFocus(panelRef, onClose);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      stopFrameFocus();
    };
  }, [open, onClose, triggerRef]);

  useReportOverlayOpen(open);
  useReturnFocus(
    open,
    () => triggerRef?.current,
    () => panelRef.current,
  );
  const keyboardOpener = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    const opener = document.activeElement;
    keyboardOpener.current =
      open &&
      focusInside &&
      !pointerWasLastInput() &&
      opener instanceof HTMLElement &&
      opener.matches(':focus-visible')
        ? opener
        : null;
  }, [open, focusInside]);
  React.useEffect(() => {
    const opener = keyboardOpener.current;
    if (panelEl === null || opener === null) {
      return;
    }
    keyboardOpener.current = null;
    const first = tabStops(panelEl)[0];
    if (document.activeElement !== opener || first === undefined) {
      return;
    }
    first.focus({ preventScroll: true });
    return swallowHeldKey();
  }, [panelEl]);
  const heldRef = React.useRef<Element | null>(null);
  React.useEffect(() => {
    if (!open) {
      return;
    }
    const track = (event: FocusEvent): void => {
      heldRef.current =
        event.target instanceof Element &&
        (panelRef.current?.contains(event.target) ?? false)
          ? event.target
          : null;
    };
    document.addEventListener('focusin', track, true);
    return () => document.removeEventListener('focusin', track, true);
  }, [open]);
  React.useLayoutEffect(() => {
    const gone = heldRef.current;
    if (gone === null || gone.isConnected) {
      return;
    }
    heldRef.current = null;
    if (!focusOnNothing(document.activeElement)) {
      return;
    }
    const trigger = triggerRef?.current;
    if (trigger?.isConnected) {
      trigger.focus({ preventScroll: true });
    } else {
      focusHomeIfLost();
    }
  });

  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;
  React.useEffect(() => {
    if (!open) {
      return;
    }
    return pushEscapeLayer({
      close: () => {
        onCloseRef.current();
      },
    });
  }, [open]);

  if (!open) {
    return null;
  }
  // Held back until the trigger has been measured, so the panel never paints
  // for one frame at the ancestor-relative position before jumping.
  if (anchor === 'viewport' && box === null) {
    return null;
  }

  return (
    <div
      ref={(node) => {
        panelRef.current = node;
        if (node !== null && box !== null) {
          showInTopLayer(node);
        }
        setPanelEl(node);
      }}
      popover={box === null ? undefined : 'manual'}
      data-slot="popover-panel"
      data-covers-browser=""
      role="dialog"
      tabIndex={panelTabIndex}
      aria-label={label}
      style={
        box !== null && contentScrolls
          ? { ...box, overflowX: 'visible', overflowY: 'visible' }
          : (box ?? undefined)
      }
      className={cn(
        popoverSurface,
        // The panel is rendered IN PLACE, inside its trigger's row, so it
        // inherits that row's `white-space` — and a row of chips or a
        // `truncate`d label is `nowrap`. Every sentence in the panel then ran
        // on one line, and the panel's own `overflow-y: auto` turned that into
        // a HORIZONTAL scroll: REPORTED against the context readout in a thread
        // header ("it's scrollable horizontally. It should not"). A panel is a
        // surface of its own, so it starts from the default; a caller that
        // wants one-line rows still says so on its own content.
        'whitespace-normal',
        // The placement utilities belong to the ancestor mode only: they are
        // `absolute` offsets, and the fixed mode carries its own inline box.
        box === null &&
          (side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'),
        box === null && (align === 'start' ? 'left-0' : 'right-0'),
        box !== null && TOP_LAYER_PANEL,
        contentScrolls && 'flex flex-col',
        className,
      )}>
      {/* A FLOATING panel is a clipping container, so it declares itself one.
          Its own box carries `overflowY: auto` — that is how a panel too tall
          for the window scrolls instead of overflowing — and CSS forces the
          other axis non-visible with it, so a picker opened from a control
          INSIDE this panel is cut on all four sides by it.

          REPORTED against the board's Run settings ("вот здесь у нас сломан
          UI… я не скроллить не могу, не выбрать ничего"): the agent picker's
          menu is `absolute` by default, which places it against this panel and
          then clips it — the rows the user was aiming at were outside the
          panel's scroll box, so the presses landed on nothing.

          Declared HERE rather than at each call site, exactly as `Dialog` does
          for its scrolling body: every popover in the app that holds a picker
          has this defect, and a prop threaded through the chip that renders
          the picker is a fix each new caller has to remember.

          `ancestor` mode sets no overflow of its own, so it clips nothing and
          the menus inside it keep the placement they have today. */}
      {box === null ? (
        children
      ) : (
        <MenuAnchorContext.Provider value="viewport">
          {children}
        </MenuAnchorContext.Provider>
      )}
    </div>
  );
}
