import { useLayoutEffect } from 'react';

import { useNarrowViewport } from './use-narrow-viewport';
import { takesTyping, useSoftKeyboardOpen } from './use-soft-keyboard-open';

export const VISIBLE_VIEWPORT_TOP = '--visible-viewport-top';
export const VISIBLE_VIEWPORT_HEIGHT = '--visible-viewport-height';
/** The bottom room a docked actions row takes in the typed field's body, its scroll padding. */
export const KEYBOARD_ACTIONS_ROOM = '--keyboard-actions-room';

/** The 8px of the surface's ground a docked row draws above itself (`styles/global.css`). */
const DOCKED_ROW_SHADOW_PX = 8;

/** Marks a surface placed by {@link VISIBLE_VIEWPORT_BOX}: its body keeps the typed field in sight. */
export const VISIBLE_VIEWPORT_SURFACE = 'data-visible-viewport';

/**
 * Set on the root while the on-screen keyboard is up on a phone: a form's
 * actions row marked `data-keyboard-actions` then docks at the bottom of its
 * body's sight (`styles/global.css`).
 */
export const SOFT_KEYBOARD_ROOT = 'data-soft-keyboard';

/**
 * A phone surface fixed to the window, placed over the part of it the
 * on-screen keyboard leaves visible. iOS keeps the window as tall under the
 * keyboard, so a surface as tall as the window keeps its lower part, and the
 * field typed in there, under the keyboard: the browser then moves the whole
 * page to show the caret instead of the surface scrolling its own body.
 * Applied only while the keyboard is up, over {@link useVisibleViewport}.
 */
export const VISIBLE_VIEWPORT_BOX =
  'max-sm:top-[var(--visible-viewport-top,0px)] max-sm:h-[var(--visible-viewport-height,100%)]';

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

/**
 * The room the actions row of the typed field's form takes at the bottom of the
 * body it scrolls in: the row, the 8px drawn above it and the body's own bottom
 * padding, never so much that less than a line of the body stays in sight.
 */
function actionsRoom(): number {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !takesTyping(field)) {
    return 0;
  }
  const surface = field.closest(`[${VISIBLE_VIEWPORT_SURFACE}]`);
  const scroller = surface === null ? null : scrollerOf(field, surface);
  if (scroller === null) {
    return 0;
  }
  for (
    let node = field.parentElement;
    node !== null && scroller.contains(node);
    node = node.parentElement
  ) {
    const row = node.querySelector('[data-keyboard-actions]');
    if (row !== null) {
      const room =
        row.getBoundingClientRect().height +
        DOCKED_ROW_SHADOW_PX +
        (parseFloat(getComputedStyle(scroller).paddingBottom) || 0);
      const sight = scroller.clientHeight - lineOf(getComputedStyle(field));
      return Math.max(0, Math.min(room, sight));
    }
  }
  return 0;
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

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!active || viewport === null || viewport === undefined) {
      return;
    }
    const root = document.documentElement;
    root.setAttribute(SOFT_KEYBOARD_ROOT, '');
    let frame = 0;
    const write = (): void => {
      root.style.setProperty(VISIBLE_VIEWPORT_TOP, `${viewport.offsetTop}px`);
      root.style.setProperty(VISIBLE_VIEWPORT_HEIGHT, `${viewport.height}px`);
      root.style.setProperty(KEYBOARD_ACTIONS_ROOM, `${actionsRoom()}px`);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(keepTypedFieldInView);
    };
    write();
    viewport.addEventListener('resize', write);
    viewport.addEventListener('scroll', write);
    document.addEventListener('focusin', write);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', write);
      viewport.removeEventListener('scroll', write);
      document.removeEventListener('focusin', write);
      root.style.removeProperty(VISIBLE_VIEWPORT_TOP);
      root.style.removeProperty(VISIBLE_VIEWPORT_HEIGHT);
      root.style.removeProperty(KEYBOARD_ACTIONS_ROOM);
      root.removeAttribute(SOFT_KEYBOARD_ROOT);
    };
  }, [active]);
}
