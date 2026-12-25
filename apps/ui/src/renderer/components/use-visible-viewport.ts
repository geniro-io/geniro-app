import { useEffect, useLayoutEffect } from 'react';

import { focusRaisesKeyboard } from './hardware-keyboard';
import { useNarrowViewport } from './use-narrow-viewport';
import {
  KEYBOARD_RISE_MS,
  takesTyping,
  useSoftKeyboardOpen,
} from './use-soft-keyboard-open';

export const VISIBLE_VIEWPORT_TOP = '--visible-viewport-top';
export const VISIBLE_VIEWPORT_HEIGHT = '--visible-viewport-height';
/** The bottom room a docked actions row takes in the typed field's body, its scroll padding. */
export const KEYBOARD_ACTIONS_ROOM = '--keyboard-actions-room';

/** The band of the surface's ground a docked row draws above itself (`styles/global.css`). */
export const KEYBOARD_ACTIONS_LIFT = '--keyboard-actions-lift';
const KEYBOARD_ACTIONS_LIFT_PX = 8;

/** The colour of the surface a docked row lies on, which it paints itself and its bands in. */
export const KEYBOARD_ACTIONS_GROUND = '--keyboard-actions-ground';

/**
 * Marks a surface placed by {@link VISIBLE_VIEWPORT_BOX}: its body keeps the
 * typed field in sight. `page` marks the app's page and a window over it,
 * where a form's actions row stays in its place.
 */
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
 * The app's own page on a phone, over the same visible part. What is left of
 * the tab bar at its foot falls under the keyboard, so nothing above the bar
 * moves at the focus.
 */
export const VISIBLE_VIEWPORT_PAGE =
  'max-sm:relative max-sm:top-[var(--visible-viewport-top,0px)] max-sm:h-[min(100%,calc(var(--visible-viewport-height,100%)+max(0px,var(--tab-bar-height)-var(--page-taken,0px))))]';

/** A finger on a page under the keyboard scrolls what is in it, never the page: Safari moves that a frame ahead of its box. */
export const VISIBLE_VIEWPORT_STILL = 'max-sm:touch-pinch-zoom';

/** The px the window has given the keyboard, under a name no surface inside the page reads as its own. */
export function visiblePageStyle(
  held: number | null,
): React.CSSProperties | undefined {
  return held === null
    ? undefined
    : ({ '--page-taken': `${held}px` } as React.CSSProperties);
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
  ground: string | null;
}

const UNDOCKED: ActionsDock = { room: 0, ground: null };

/**
 * How the actions row of the typed field's form docks in the body it sticks
 * in: the room it takes at the bottom (the row, the band drawn above it and the
 * body's own bottom padding) and the ground it lies on. Undocked when no field
 * takes typing, its form has no row or the body would keep less than a line in
 * sight beside it, where the text matters more and the row stays in place.
 */
function actionsDock(): ActionsDock {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !takesTyping(field)) {
    return UNDOCKED;
  }
  const surface = field.closest(`[${VISIBLE_VIEWPORT_SURFACE}]`);
  if (surface?.getAttribute(VISIBLE_VIEWPORT_SURFACE) === 'page') {
    return UNDOCKED;
  }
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
  const room =
    row.getBoundingClientRect().height +
    KEYBOARD_ACTIONS_LIFT_PX +
    (parseFloat(getComputedStyle(body).paddingBottom) || 0);
  return body.clientHeight - room >= lineOf(getComputedStyle(field))
    ? { room, ground: groundOf(row) }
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
 */
export function keepTypedFieldInView(): void {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !takesTyping(field)) {
    return;
  }
  const surface = field.closest(`[${VISIBLE_VIEWPORT_SURFACE}]`);
  const scroller = surface === null ? null : scrollerOf(field, surface);
  if (scroller === null) {
    return;
  }
  const box = field.getBoundingClientRect();
  const room = scroller.getBoundingClientRect();
  const top = room.top;
  const bottom =
    room.bottom -
    (parseFloat(getComputedStyle(scroller).scrollPaddingBottom) || 0);
  const inSight = Math.min(box.bottom, bottom) - Math.max(box.top, top);
  if (inSight >= firstLineInset(field, box.top >= top ? 'top' : 'bottom')) {
    return;
  }
  const showEnd = caretAtEnd(field) || box.bottom - box.top <= bottom - top;
  scroller.scrollTop += showEnd ? box.bottom - bottom : box.top - top;
}

/**
 * Focuses a tapped field before the browser does, so iOS plans no scroll of the
 * document for it. Its page is about to be cut to the visible part, where that
 * scroll ends nowhere, and the header would drop to the middle of the screen
 * and glide back up with the keyboard.
 */
function focusWithoutScroll({ target }: MouseEvent): void {
  const field =
    target instanceof Element
      ? target.closest<HTMLElement>('input, textarea, [contenteditable]')
      : null;
  if (field !== document.activeElement && focusRaisesKeyboard(field)) {
    field?.focus({ preventScroll: true });
  }
}

/**
 * Takes back the scroll iOS gives the document for a field its keyboard would
 * cover. Every surface is cut to the visible part and brings the field into
 * view itself, and that scroll carries it off the screen until the keyboard
 * stands, when `offsetTop` first tells of it. Returns the stop.
 */
function undoKeyboardScroll(onUndone: () => void): () => void {
  const until = performance.now() + KEYBOARD_RISE_MS;
  let frame = 0;
  const look = (): void => {
    if (window.scrollY > 0) {
      const field = document.activeElement;
      if (
        field !== null &&
        takesTyping(field) &&
        field.closest(`[${VISIBLE_VIEWPORT_SURFACE}]`) !== null
      ) {
        window.scrollTo(0, 0);
        onUndone();
      }
    } else if (performance.now() < until) {
      frame = requestAnimationFrame(look);
    }
  };
  look();
  return () => cancelAnimationFrame(frame);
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
    if (!phone) {
      return;
    }
    document.addEventListener('mousedown', focusWithoutScroll, true);
    return () =>
      document.removeEventListener('mousedown', focusWithoutScroll, true);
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
    let undone = false;
    const write = (): void => {
      // `offsetTop` tells of an undone scroll for a frame or two more.
      const top = undone && window.scrollY === 0 ? 0 : viewport.offsetTop;
      const below = window.innerHeight - (top - window.scrollY);
      const height = Math.min(viewport.height, below);
      root.style.setProperty(VISIBLE_VIEWPORT_TOP, `${top}px`);
      root.style.setProperty(VISIBLE_VIEWPORT_HEIGHT, `${height}px`);
      const { room, ground } = actionsDock();
      root.style.setProperty(KEYBOARD_ACTIONS_ROOM, `${room}px`);
      root.toggleAttribute(DOCKED_ACTIONS_ROOT, room > 0);
      if (ground === null) {
        root.style.removeProperty(KEYBOARD_ACTIONS_GROUND);
      } else {
        root.style.setProperty(KEYBOARD_ACTIONS_GROUND, ground);
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(keepTypedFieldInView);
    };
    let stopUndoing = (): void => {};
    const show = (): void => {
      stopUndoing();
      stopUndoing = undoKeyboardScroll(() => {
        undone = true;
        write();
      });
      write();
    };
    show();
    const themes = new MutationObserver(write);
    themes.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    viewport.addEventListener('resize', show);
    viewport.addEventListener('scroll', write);
    document.addEventListener('focusin', show);
    return () => {
      cancelAnimationFrame(frame);
      stopUndoing();
      themes.disconnect();
      viewport.removeEventListener('resize', show);
      viewport.removeEventListener('scroll', write);
      document.removeEventListener('focusin', show);
      root.style.removeProperty(VISIBLE_VIEWPORT_TOP);
      root.style.removeProperty(VISIBLE_VIEWPORT_HEIGHT);
      root.style.removeProperty(KEYBOARD_ACTIONS_ROOM);
      root.style.removeProperty(KEYBOARD_ACTIONS_LIFT);
      root.style.removeProperty(KEYBOARD_ACTIONS_GROUND);
      root.removeAttribute(DOCKED_ACTIONS_ROOT);
    };
  }, [active]);
}
