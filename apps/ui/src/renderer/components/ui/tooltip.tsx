import * as React from 'react';
import { createPortal } from 'react-dom';

import {
  onTipsDismissed,
  reachesBrowserPage,
  useReportOverlayOpen,
} from '../browser-occlusion';
import { pointerWasLastInput } from './last-input';
import { raiseInTopLayer } from './top-layer';
import { cn } from './utils';

export const TOOLTIP_OPEN_DELAY_MS = 300;

const TOOLTIP_WARM_MS = 500;

/** How far the pointer moves after a press before a tip may open again. */
const PRESS_STILL_PX = 6;

const GAP_PX = 8;
const EDGE_MARGIN_PX = 8;
const ARROW_INSET_PX = 12;

const PARKED_ATTR = 'data-tooltip-title';

type TooltipSide = 'top' | 'bottom' | 'right';

/** A row that asks for its tips beside it rather than over its neighbours. */
const RIGHT_SIDE = '[data-tip-side="right"]';

function placeRight(
  anchor: Pick<DOMRect, 'right' | 'top' | 'height'>,
  tip: { width: number; height: number },
  viewport: { width: number; height: number },
): { left: number; top: number; side: 'right'; arrow: number } | null {
  const left = anchor.right + GAP_PX;
  if (left + tip.width > viewport.width - EDGE_MARGIN_PX) {
    return null;
  }
  const centre = anchor.top + anchor.height / 2;
  const top = Math.min(
    Math.max(centre - tip.height / 2, EDGE_MARGIN_PX),
    Math.max(EDGE_MARGIN_PX, viewport.height - tip.height - EDGE_MARGIN_PX),
  );
  const arrow = Math.min(
    Math.max(centre - top, ARROW_INSET_PX),
    Math.max(ARROW_INSET_PX, tip.height - ARROW_INSET_PX),
  );
  return { left, top, side: 'right', arrow };
}

export function placeTooltip(
  anchor: Pick<
    DOMRect,
    'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'
  >,
  tip: { width: number; height: number },
  viewport: { width: number; height: number },
  prefer?: 'right',
): {
  left: number;
  top: number;
  side: TooltipSide;
  arrow: number | null;
} {
  const beside = prefer === 'right' ? placeRight(anchor, tip, viewport) : null;
  if (beside !== null) {
    return beside;
  }
  const below = viewport.height - anchor.bottom - GAP_PX - EDGE_MARGIN_PX;
  const above = anchor.top - GAP_PX - EDGE_MARGIN_PX;
  const fits = tip.height <= below || tip.height <= above;
  const side =
    tip.height <= below || (tip.height > above && below >= above)
      ? 'bottom'
      : 'top';
  const wanted =
    side === 'bottom'
      ? anchor.bottom + GAP_PX
      : anchor.top - GAP_PX - tip.height;
  const top = Math.min(
    Math.max(wanted, EDGE_MARGIN_PX),
    Math.max(EDGE_MARGIN_PX, viewport.height - tip.height - EDGE_MARGIN_PX),
  );
  const centre = anchor.left + anchor.width / 2;
  const left = Math.min(
    Math.max(centre - tip.width / 2, EDGE_MARGIN_PX),
    Math.max(EDGE_MARGIN_PX, viewport.width - tip.width - EDGE_MARGIN_PX),
  );
  const arrow = fits
    ? Math.min(
        Math.max(centre - left, ARROW_INSET_PX),
        Math.max(ARROW_INSET_PX, tip.width - ARROW_INSET_PX),
      )
    : null;
  return { left, top, side, arrow };
}

const TITLED = `[title]:not([title=""]):not(iframe), [${PARKED_ATTR}]`;

/**
 * A titled mark inside a control, whose tip also opens when the keyboard
 * reaches that control: the mark itself takes no focus, so hover alone would
 * leave the keyboard with no tip.
 */
const FOCUS_TIP = '[data-focus-tip]';

/** A panel, menu or window that stands over the page. */
const LAYER =
  '[popover], [data-slot="popover-panel"], [data-slot="menu-panel"]';

/** Whether something opened above `anchor` covers the point its tip would name. */
function isCovered(anchor: Element, box: DOMRect): boolean {
  if (typeof document.elementFromPoint !== 'function') {
    return false;
  }
  const hit = document.elementFromPoint(
    box.left + box.width / 2,
    box.top + box.height / 2,
  );
  const layer = hit === null ? null : hit.closest(LAYER);
  return layer !== null && !layer.contains(anchor);
}

function titledElement(node: EventTarget | null): Element | null {
  if (!(node instanceof Element)) {
    return null;
  }
  return node.closest(TITLED);
}

function titledBeneath(hit: Element, x: number, y: number): Element | null {
  const layer = hit.closest(LAYER);
  let scope: Element | null = hit;
  for (let depth = 0; scope !== null && depth < 3; depth += 1) {
    let best: Element | null = null;
    let bestArea = Number.POSITIVE_INFINITY;
    for (const element of scope.querySelectorAll(TITLED)) {
      // Ahead of the box: reading one inside a skipped transcript row lays the
      // whole row out, once per title.
      if (
        typeof element.checkVisibility === 'function' &&
        !element.checkVisibility({
          contentVisibilityAuto: true,
          opacityProperty: true,
          visibilityProperty: true,
        })
      ) {
        continue;
      }
      const r = element.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) {
        continue;
      }
      if (element.closest('[aria-hidden="true"]') !== null) {
        continue;
      }
      if (layer !== null && !layer.contains(element)) {
        continue;
      }
      const area = r.width * r.height;
      if (area < bestArea) {
        best = element;
        bestArea = area;
      }
    }
    if (best !== null) {
      return best;
    }
    scope = scope === layer ? null : scope.parentElement;
  }
  return null;
}

const words = (text: string): string =>
  text.replace(/\s+/g, ' ').trim().toLowerCase();

/** Text under `element` a reader can see: words kept for a screen reader alone are none of it. */
function visibleWords(element: Element): string {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let seen = '';
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.parentElement?.closest('.sr-only') === null) {
      seen += ` ${node.textContent ?? ''}`;
    }
  }
  return words(seen);
}

const isCut = (element: Element): boolean =>
  element.scrollWidth > element.clientWidth + 1 &&
  getComputedStyle(element).textOverflow === 'ellipsis';

const isClamped = (element: Element): boolean =>
  element.scrollHeight > element.clientHeight + 1 &&
  getComputedStyle(element).webkitLineClamp !== 'none';

/** Whether the title only repeats words that already stand on the element in full. */
function repeatsItsWords(element: Element, title: string): boolean {
  if (!visibleWords(element).includes(words(title))) {
    return false;
  }
  const around = [
    element,
    element.parentElement,
    element.parentElement?.parentElement,
  ];
  return ![...around, ...element.querySelectorAll('*')].some(
    (box) => box instanceof HTMLElement && (isCut(box) || isClamped(box)),
  );
}

function park(element: Element): string {
  const title = element.getAttribute('title');
  if (title !== null) {
    element.setAttribute(PARKED_ATTR, title);
    element.removeAttribute('title');
  }
  return element.getAttribute(PARKED_ATTR) ?? '';
}

function unpark(element: Element): void {
  const parked = element.getAttribute(PARKED_ATTR);
  element.removeAttribute(PARKED_ATTR);
  if (parked !== null && !element.hasAttribute('title')) {
    element.setAttribute('title', parked);
  }
}

/**
 * The tip's surface and its arrow. `TooltipLayer` positions it beside the
 * hovered control; the catalog draws it in place to show its look.
 */
export function TooltipBubble({
  arrow,
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  /** `offset` runs along the edge the arrow sits on. */
  arrow: { side: TooltipSide; offset: number } | null;
}): React.JSX.Element {
  return (
    <div
      data-slot="tooltip"
      className={cn(
        'relative overflow-visible max-w-[min(24rem,calc(100vw-16px))] rounded-md bg-accent px-[8px] py-[5px] text-[12px] leading-snug font-normal break-words whitespace-pre-line text-foreground shadow-[0_0_0_1px_var(--border),0_6px_18px_rgb(0_0_0/0.25)]',
        className,
      )}
      {...props}>
      {arrow === null ? null : (
        <span
          aria-hidden
          data-slot="tooltip-arrow"
          style={
            arrow.side === 'right'
              ? { top: arrow.offset }
              : { left: arrow.offset }
          }
          className={cn(
            'absolute size-[8px] rotate-45 bg-accent',
            arrow.side === 'right'
              ? '-left-[4px] -translate-y-1/2'
              : '-translate-x-1/2',
            arrow.side === 'bottom' && '-top-[4px]',
            arrow.side === 'top' && '-bottom-[4px]',
          )}
        />
      )}
      {children}
    </div>
  );
}

export function TooltipLayer(): React.JSX.Element | null {
  const [tip, setTip] = React.useState<{
    text: string;
    anchor: Element;
  } | null>(null);
  const [position, setPosition] = React.useState<
    (ReturnType<typeof placeTooltip> & { coversPage: boolean }) | null
  >(null);
  const tipRef = React.useRef<HTMLDivElement | null>(null);
  const tipId = React.useId();
  const coversPage = position?.coversPage === true;
  useReportOverlayOpen(coversPage, 'tip');

  React.useEffect(() => {
    let active: Element | null = null;
    let activeBeneath = false;
    let pressed = false;
    let moveFrame = 0;
    let lastMove: PointerEvent | null = null;
    let openTimer: ReturnType<typeof setTimeout> | null = null;
    let closedAt = Number.NEGATIVE_INFINITY;
    let shown = false;
    let at: { x: number; y: number } | null = null;
    // What a press opens or shuts slides under a still pointer, which asked for no tip.
    let pressedAt: { x: number; y: number } | null = null;

    const cancelOpen = (): void => {
      if (openTimer !== null) {
        clearTimeout(openTimer);
        openTimer = null;
      }
    };
    const hide = (): void => {
      cancelOpen();
      if (shown) {
        closedAt = Date.now();
        shown = false;
      }
      setTip(null);
    };
    const show = (element: Element): void => {
      openTimer = null;
      if (active !== element || pressed || !element.isConnected) {
        return;
      }
      const text = park(element).trim();
      if (text === '' || repeatsItsWords(element, text)) {
        return;
      }
      shown = true;
      setTip({ text, anchor: element });
    };
    const watcher = new MutationObserver(() => {
      if (active === null || !active.hasAttribute('title')) {
        return;
      }
      const text = park(active).trim();
      if (shown) {
        setTip(text === '' ? null : { text, anchor: active });
      }
    });
    const release = (): void => {
      watcher.disconnect();
      if (active !== null) {
        unpark(active);
      }
      active = null;
      activeBeneath = false;
      pressed = false;
      hide();
    };

    const consider = (event: PointerEvent): void => {
      if (event.pointerType === 'touch' || event.buttons !== 0) {
        return;
      }
      at = { x: event.clientX, y: event.clientY };
      if (pressedAt !== null) {
        if (
          Math.hypot(at.x - pressedAt.x, at.y - pressedAt.y) < PRESS_STILL_PX
        ) {
          return;
        }
        pressedAt = null;
      }
      const own = titledElement(event.target);
      const element =
        own ??
        (event.target instanceof Element
          ? titledBeneath(event.target, event.clientX, event.clientY)
          : null);
      if (element === active) {
        return;
      }
      release();
      if (element === null) {
        return;
      }
      active = element;
      activeBeneath = own === null;
      park(element);
      watcher.observe(element, {
        attributes: true,
        attributeFilter: ['title'],
      });
      const warm = Date.now() - closedAt < TOOLTIP_WARM_MS;
      openTimer = setTimeout(
        () => show(element),
        warm ? 0 : TOOLTIP_OPEN_DELAY_MS,
      );
    };
    const onMove = (event: PointerEvent): void => {
      if (event.buttons !== 0) {
        return;
      }
      lastMove = event;
      if (moveFrame !== 0) {
        return;
      }
      moveFrame = requestAnimationFrame(() => {
        moveFrame = 0;
        if (lastMove !== null) {
          consider(lastMove);
        }
      });
    };
    const onOut = (event: PointerEvent): void => {
      if (active === null) {
        return;
      }
      const next = event.relatedTarget;
      if (next instanceof Node && active.contains(next)) {
        return;
      }
      if (activeBeneath && next !== null) {
        return;
      }
      release();
    };
    const onPress = (): void => {
      pressed = true;
      pressedAt = at;
      hide();
    };
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target;
      if (!(target instanceof Element) || pointerWasLastInput()) {
        return;
      }
      const element = target.matches(FOCUS_TIP)
        ? target
        : target.querySelector(FOCUS_TIP);
      if (element === null) {
        return;
      }
      release();
      active = element;
      park(element);
      openTimer = setTimeout(() => show(element), 0);
    };
    const onFocusOut = (event: FocusEvent): void => {
      const target = event.target;
      if (
        active !== null &&
        active.matches(FOCUS_TIP) &&
        target instanceof Element &&
        target.contains(active)
      ) {
        release();
      }
    };
    const onScroll = (): void => {
      hide();
    };

    document.addEventListener('pointerover', consider, true);
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerout', onOut, true);
    document.addEventListener('pointerdown', onPress, true);
    document.addEventListener('keydown', onPress, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('wheel', onScroll, {
      capture: true,
      passive: true,
    });
    window.addEventListener('blur', release);
    const stopDismissals = onTipsDismissed(onPress);
    return () => {
      stopDismissals();
      document.removeEventListener('pointerover', consider, true);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerout', onOut, true);
      cancelAnimationFrame(moveFrame);
      document.removeEventListener('pointerdown', onPress, true);
      document.removeEventListener('keydown', onPress, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('wheel', onScroll, true);
      window.removeEventListener('blur', release);
      release();
    };
  }, []);

  React.useLayoutEffect(() => {
    if (tip === null) {
      setPosition(null);
      return;
    }
    if (tipRef.current !== null) {
      raiseInTopLayer(tipRef.current);
    }
    let frame = 0;
    const follow = (): void => {
      const element = tipRef.current;
      if (!tip.anchor.isConnected) {
        setTip(null);
        return;
      }
      if (element !== null) {
        const size = {
          width: element.offsetWidth,
          height: element.offsetHeight,
        };
        const beside = tip.anchor.closest(RIGHT_SIDE);
        const box = (beside ?? tip.anchor).getBoundingClientRect();
        if (isCovered(tip.anchor, box)) {
          setTip(null);
          return;
        }
        const next = placeTooltip(
          box,
          size,
          { width: window.innerWidth, height: window.innerHeight },
          beside === null ? undefined : 'right',
        );
        const covers = reachesBrowserPage({
          left: next.left,
          top: next.top,
          ...size,
        });
        setPosition((was) =>
          was !== null &&
          was.left === next.left &&
          was.top === next.top &&
          was.side === next.side &&
          was.arrow === next.arrow &&
          was.coversPage === covers
            ? was
            : { ...next, coversPage: covers },
        );
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [tip]);

  if (tip === null) {
    return null;
  }
  return createPortal(
    <TooltipBubble
      ref={tipRef}
      id={tipId}
      role="tooltip"
      popover="manual"
      data-covers-browser={coversPage ? '' : undefined}
      style={
        position === null
          ? { left: 0, top: 0, visibility: 'hidden' }
          : { left: position.left, top: position.top }
      }
      arrow={
        position === null || position.arrow === null
          ? null
          : { side: position.side, offset: position.arrow }
      }
      className="pointer-events-none fixed inset-auto z-60 m-0 animate-fade-in">
      {tip.text}
    </TooltipBubble>,
    document.body,
  );
}
