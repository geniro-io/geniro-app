import { useEffect, useLayoutEffect } from 'react';

import { isIosBrowser } from '../keyboard-shrinks-page';
import { focusRaisesKeyboard } from './hardware-keyboard';
import { useNarrowViewport } from './use-narrow-viewport';
import {
  takesTyping,
  useSoftKeyboardOpen,
  useTypedUnderKeyboard,
} from './use-soft-keyboard-open';

export const VISIBLE_VIEWPORT_TOP = '--visible-viewport-top';
export const VISIBLE_VIEWPORT_HEIGHT = '--visible-viewport-height';
/** The bottom room a docked actions row takes in the typed field's body, its scroll padding. */
export const KEYBOARD_ACTIONS_ROOM = '--keyboard-actions-room';

/** The bottom padding of the body a docked row sticks in, which would otherwise hold the row that far over the edge. */
export const KEYBOARD_ACTIONS_PAD = '--keyboard-actions-pad';
/** What of that padding stays under a docked row (`styles/global.css`). */
const KEYBOARD_ACTIONS_SKIRT_PX = 14;

/** The band of the surface's ground a docked row draws above itself (`styles/global.css`). */
export const KEYBOARD_ACTIONS_LIFT = '--keyboard-actions-lift';
const KEYBOARD_ACTIONS_LIFT_PX = 8;

/** The colour of the surface a docked row lies on, which it paints itself and its bands in. */
export const KEYBOARD_ACTIONS_GROUND = '--keyboard-actions-ground';

/** Marks a surface placed by {@link VISIBLE_VIEWPORT_BOX}: its body keeps the typed field in sight. */
export const VISIBLE_VIEWPORT_SURFACE = 'data-visible-viewport';

/**
 * Set on the root while the on-screen keyboard is up on a phone and the typed
 * field's body keeps a line in sight beside its actions row: the row marked
 * `data-keyboard-actions` then docks at the bottom of that sight
 * (`styles/global.css`).
 */
export const DOCKED_ACTIONS_ROOT = 'data-keyboard-actions-docked';

/**
 * A phone surface fixed to the window, placed over the part of it the
 * on-screen keyboard leaves visible. iOS keeps the window as tall under the
 * keyboard, so a surface as tall as the window keeps its lower part, and the
 * field typed in there, under the keyboard: the browser then moves the whole
 * page to show the caret instead of the surface scrolling its own body.
 * Applied only while the keyboard is up, over {@link useVisibleViewport}.
 * A surface that ends above the tab bar sets `--keyboard-taken` and stays clear
 * of what is left of the bar, so it does not drop at the focus.
 */
export const VISIBLE_VIEWPORT_BOX =
  'max-sm:top-[var(--visible-viewport-top,0px)] max-sm:h-[min(var(--visible-viewport-height,100%),calc(100%-var(--visible-viewport-top,0px)-max(0px,var(--tab-bar-height)-var(--keyboard-taken,var(--tab-bar-height)))))]';

/**
 * The app's own page on a phone while a chat's field is typed in, over the same
 * visible part, so the chat's header stays on screen on iOS too. What is left
 * of the tab bar at its foot falls under the keyboard.
 *
 * It scrolls by one pixel, or iOS scrolls its document under the keyboard,
 * header and all: with a swipe nothing here scrolls, and with one on the
 * messages too, since the caret of a field outside any scroller gets a system
 * layer that covers the window.
 */
const VISIBLE_VIEWPORT_PAGE =
  'max-sm:relative max-sm:top-[var(--visible-viewport-top,0px)] max-sm:h-[min(100%,calc(var(--visible-viewport-height,100%)+max(0px,var(--tab-bar-height)-var(--page-taken,0px))))] ' +
  'max-sm:overflow-x-hidden max-sm:overflow-y-auto max-sm:overscroll-none max-sm:[scrollbar-width:none] max-sm:after:pointer-events-none max-sm:after:absolute max-sm:after:top-0 max-sm:after:left-0 max-sm:after:h-[calc(100%+1px)] max-sm:after:w-px';

/** Marks the pane of a chat: whatever field in it is typed in, the app's page stands over the visible part. */
const CHAT_PAGE = 'data-chat-page';

/** The chat's pane a field stands in, unless a layer of its own holds it. */
const chatPageOf = (field: Element): Element | null =>
  field.closest(`[popover], [${VISIBLE_VIEWPORT_SURFACE}]`) === null
    ? field.closest(`[${CHAT_PAGE}]`)
    : null;

/** The class and style that keep the app's page over the visible part; `held` is the tab bar's (`useHeldTabBar`). */
export function useVisiblePage(held: number | null): {
  className: string;
  style: React.CSSProperties | undefined;
} {
  const phone = useNarrowViewport();
  const typing = useTypedUnderKeyboard(
    (field) => chatPageOf(field) !== null || null,
  );
  return phone && typing === true
    ? {
        className: VISIBLE_VIEWPORT_PAGE,
        style: { '--page-taken': `${held ?? 0}px` } as React.CSSProperties,
      }
    : { className: '', style: undefined };
}

function scrollerOf(field: HTMLElement, surface: Element): HTMLElement | null {
  for (
    let node = field.parentElement;
    node !== null && surface.contains(node);
    node = node.parentElement
  ) {
    const { overflowY } = getComputedStyle(node);
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight
    ) {
      return node;
    }
  }
  return null;
}

function lineOf(style: CSSStyleDeclaration): number {
  return parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2 || 0;
}

function firstLineInset(field: HTMLElement, edge: 'top' | 'bottom'): number {
  const style = getComputedStyle(field);
  const line = lineOf(style);
  const padding = edge === 'top' ? style.paddingTop : style.paddingBottom;
  const border =
    edge === 'top' ? style.borderTopWidth : style.borderBottomWidth;
  return line + (parseFloat(padding) || 0) + (parseFloat(border) || 0);
}

function caretAtEnd(field: HTMLElement): boolean {
  return (
    (field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement) &&
    field.value !== '' &&
    field.selectionEnd === field.value.length
  );
}

/** The body a docked row sticks in: its nearest scroll container, as `position: sticky` finds it. */
function stickyBodyOf(row: Element): HTMLElement | null {
  for (let node = row.parentElement; node !== null; node = node.parentElement) {
    if (/auto|scroll|hidden/.test(getComputedStyle(node).overflowY)) {
      return node;
    }
  }
  return null;
}

/** The alpha of a computed colour: `rgba(r, g, b, a)`, `rgb(r g b / a)`, `oklch(l c h / a)`; 1 when it gives none. */
function alphaOf(color: string): number {
  if (color === '' || color === 'transparent') {
    return 0;
  }
  const inner = /\(([^)]*)\)/.exec(color)?.[1] ?? '';
  const [channels, slashed] = inner.split('/');
  const alpha = slashed ?? channels!.split(',')[3];
  if (alpha === undefined) {
    return 1;
  }
  const value = parseFloat(alpha);
  return alpha.trim().endsWith('%') ? value / 100 : value;
}

/** The background of the nearest box under the row that paints an opaque one: the card or the surface it lies on. */
function groundOf(row: Element): string | null {
  for (let node = row.parentElement; node !== null; node = node.parentElement) {
    const { backgroundColor } = getComputedStyle(node);
    if (alphaOf(backgroundColor) >= 1) {
      return backgroundColor;
    }
  }
  return null;
}

interface ActionsDock {
  room: number;
  pad: number;
  ground: string | null;
}

const UNDOCKED: ActionsDock = { room: 0, pad: 0, ground: null };

/**
 * How the actions row of the typed field's form docks in the body it sticks
 * in: the room it takes at the bottom (the row, the band drawn above it and what
 * is left under it), the body's own bottom padding and the ground it lies on.
 * Undocked when no field takes typing, its form has no row or the body would keep
 * less than a line in sight beside it, where the text matters more and the row
 * stays in place.
 */
function actionsDock(): ActionsDock {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !takesTyping(field)) {
    return UNDOCKED;
  }
  const surface = field.closest(`[${VISIBLE_VIEWPORT_SURFACE}]`);
  let row: Element | null = null;
  for (
    let node = field.parentElement;
    row === null && node !== null && surface?.contains(node) === true;
    node = node.parentElement
  ) {
    row = node.querySelector('[data-keyboard-actions]');
  }
  const body = row === null ? null : stickyBodyOf(row);
  if (row === null || body === null || surface?.contains(body) !== true) {
    return UNDOCKED;
  }
  const pad = parseFloat(getComputedStyle(body).paddingBottom) || 0;
  const room =
    row.getBoundingClientRect().height +
    KEYBOARD_ACTIONS_LIFT_PX +
    Math.min(pad, KEYBOARD_ACTIONS_SKIRT_PX);
  return body.clientHeight - room >= lineOf(getComputedStyle(field))
    ? { room, pad, ground: groundOf(row) }
    : UNDOCKED;
}

/**
 * Scrolls the body of the surface holding the typed field, and nothing above
 * it, when no line of the field is in its sight: a surface that shrinks to the
 * visible part leaves a field low in a form under its new bottom edge, or only
 * its frame above it, until the first key. A field with a whole line still in
 * sight is left to the browser, which keeps the caret there itself, so a long
 * text typed at its end never jumps to its first line. Brought back, a field
 * shows its end when the caret is there or the whole field fits, and its
 * start otherwise. The body's bottom scroll padding, the room a docked actions
 * row takes, is out of sight.
 *
 * In a chat's pane the whole field comes into sight, with its scroll margin,
 * when there is room: the browser is kept from scrolling to it
 * ({@link holdPageStill}). A docked card scrolls to its own field
 * (`use-keep-field-in-view.ts`).
 */
export function keepTypedFieldInView(): void {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !takesTyping(field)) {
    return;
  }
  const chat = field.closest('[data-slot="pinned-request-cards"]')
    ? null
    : chatPageOf(field);
  const surface = chat ?? field.closest(`[${VISIBLE_VIEWPORT_SURFACE}]`);
  const scroller = surface === null ? null : scrollerOf(field, surface);
  if (scroller === null) {
    return;
  }
  const box = field.getBoundingClientRect();
  const room = scroller.getBoundingClientRect();
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(scroller);
  const top = room.top + (parseFloat(scrollPaddingTop) || 0);
  const bottom = room.bottom - (parseFloat(scrollPaddingBottom) || 0);
  if (chat !== null) {
    const style = getComputedStyle(field);
    const above = box.top - (parseFloat(style.scrollMarginTop) || 0) - top;
    const below =
      box.bottom + (parseFloat(style.scrollMarginBottom) || 0) - bottom;
    if (below - above <= bottom - top) {
      scroller.scrollTop += Math.max(0, below) + Math.min(0, above);
      return;
    }
  }
  const inSight = Math.min(box.bottom, bottom) - Math.max(box.top, top);
  if (inSight >= firstLineInset(field, box.top >= top ? 'top' : 'bottom')) {
    return;
  }
  const showEnd = caretAtEnd(field) || box.bottom - box.top <= bottom - top;
  scroller.scrollTop += showEnd ? box.bottom - bottom : box.top - top;
}

/**
 * Keeps iOS from scrolling the document to a tapped chat field: its page is
 * about to be cut to the visible part, and the header would drop to the middle
 * of the screen and glide back up. iOS scrolls to no field it finds fully
 * transparent as the focus lands, one painted frame.
 */
function holdPageStill({ target }: MouseEvent): void {
  if (
    !(target instanceof HTMLElement) ||
    target === document.activeElement ||
    !focusRaisesKeyboard(target) ||
    chatPageOf(target) === null
  ) {
    return;
  }
  target.style.opacity = '0';
  requestAnimationFrame(() =>
    requestAnimationFrame(() => target.style.removeProperty('opacity')),
  );
}

/**
 * Publishes the visible part of the window (`visualViewport`) on the root as
 * {@link VISIBLE_VIEWPORT_TOP} and {@link VISIBLE_VIEWPORT_HEIGHT} while the
 * on-screen keyboard is up on a phone, for {@link VISIBLE_VIEWPORT_BOX}.
 * Mounted once, by the app. After each change it brings the typed field back
 * into its surface's view ({@link keepTypedFieldInView}).
 */
export function useVisibleViewport(): void {
  const keyboard = useSoftKeyboardOpen();
  const phone = useNarrowViewport();
  const active = keyboard && phone;

  useEffect(() => {
    if (!phone || !isIosBrowser()) {
      return;
    }
    document.addEventListener('mousedown', holdPageStill, true);
    return () => document.removeEventListener('mousedown', holdPageStill, true);
  }, [phone]);

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!active || viewport === null || viewport === undefined) {
      return;
    }
    const root = document.documentElement;
    root.style.setProperty(
      KEYBOARD_ACTIONS_LIFT,
      `${KEYBOARD_ACTIONS_LIFT_PX}px`,
    );
    let frame = 0;
    // A chat field that takes a line would push its buttons under the keyboard.
    const growth =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(keepTypedFieldInView);
    let grown: Element | null = null;
    const watchGrowth = (field: Element | null): void => {
      if (field !== grown) {
        growth?.disconnect();
        grown = field;
        if (field !== null && chatPageOf(field) !== null) {
          growth?.observe(field);
        }
      }
    };
    const write = (): void => {
      watchGrowth(document.activeElement);
      root.style.setProperty(VISIBLE_VIEWPORT_TOP, `${viewport.offsetTop}px`);
      root.style.setProperty(VISIBLE_VIEWPORT_HEIGHT, `${viewport.height}px`);
      const { room, pad, ground } = actionsDock();
      root.style.setProperty(KEYBOARD_ACTIONS_ROOM, `${room}px`);
      root.style.setProperty(KEYBOARD_ACTIONS_PAD, `${pad}px`);
      root.toggleAttribute(DOCKED_ACTIONS_ROOT, room > 0);
      if (ground === null) {
        root.style.removeProperty(KEYBOARD_ACTIONS_GROUND);
      } else {
        root.style.setProperty(KEYBOARD_ACTIONS_GROUND, ground);
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(keepTypedFieldInView);
    };
    // A tap on a docked button focuses the dialog's card before its click lands.
    const focused = (): void => {
      if (takesTyping(document.activeElement)) {
        write();
      }
    };
    write();
    const themes = new MutationObserver(write);
    themes.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    viewport.addEventListener('resize', write);
    viewport.addEventListener('scroll', write);
    document.addEventListener('focusin', focused);
    return () => {
      cancelAnimationFrame(frame);
      growth?.disconnect();
      themes.disconnect();
      viewport.removeEventListener('resize', write);
      viewport.removeEventListener('scroll', write);
      document.removeEventListener('focusin', focused);
      root.style.removeProperty(VISIBLE_VIEWPORT_TOP);
      root.style.removeProperty(VISIBLE_VIEWPORT_HEIGHT);
      root.style.removeProperty(KEYBOARD_ACTIONS_ROOM);
      root.style.removeProperty(KEYBOARD_ACTIONS_PAD);
      root.style.removeProperty(KEYBOARD_ACTIONS_LIFT);
      root.style.removeProperty(KEYBOARD_ACTIONS_GROUND);
      root.removeAttribute(DOCKED_ACTIONS_ROOT);
    };
  }, [active]);
}
