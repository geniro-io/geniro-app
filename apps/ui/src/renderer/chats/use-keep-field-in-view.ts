import { useLayoutEffect, useState } from 'react';

import { focusBringsKeyboard } from '../components/hardware-keyboard';
import { cssZoomOf } from '../components/ui/css-zoom';
import { mediaMatches } from '../components/use-media-query';
import {
  KEYBOARD_RISE_MS,
  takesTyping,
} from '../components/use-soft-keyboard-open';
import { watchPress } from '../components/watch-press';

const FOOTER = '[data-slot="transcript-card-footer"]';

/** The boxes a card is answered in: each scrolls it under its pinned buttons. */
export const CARD_SCROLLERS = [
  'pinned-request-cards',
  'attention-card-body',
  'answer-popover',
]
  .map((slot) => `[data-slot="${slot}"]`)
  .join(', ');

/** The air a field brought into view keeps above the card's pinned buttons. */
const FIELD_GAP = 8;

export function footerOver(
  field: HTMLElement,
  scroller: HTMLElement,
): HTMLElement | null {
  for (
    let node = field.parentElement;
    node !== null && node !== scroller;
    node = node.parentElement
  ) {
    const footer = node.querySelector<HTMLElement>(
      `:scope > [data-slot="transcript-card-footer-slot"] > ${FOOTER}, :scope > ${FOOTER}`,
    );
    if (footer !== null) {
      return footer;
    }
  }
  return null;
}

/** What is kept in view with a field: the whole box it is dictated into, where its recording stands. */
const boxOf = (field: HTMLElement): HTMLElement =>
  field.closest<HTMLElement>('[data-slot="dictated-field"]') ?? field;

function typedIn(scroller: HTMLElement): HTMLElement | null {
  const field = document.activeElement;
  return field instanceof HTMLElement &&
    scroller.contains(field) &&
    takesTyping(field) &&
    field.closest(FOOTER) === null
    ? field
    : null;
}

function freeRoom(
  field: HTMLElement,
  scroller: HTMLElement,
  scrollerHeight: number,
  gap = 0,
): { top: number; bottom: number } {
  const { top } = scroller.getBoundingClientRect();
  const zoom = cssZoomOf(scroller);
  const footer =
    footerOver(field, scroller)?.getBoundingClientRect().height ?? 0;
  const covered = footer === 0 ? 0 : footer + gap * zoom;
  return { top, bottom: top + scrollerHeight * zoom - covered };
}

const SCROLL_PADDING = 'scroll-padding-bottom';

// A browser scrolls the caret to its box's edge, which on a touch screen is
// under the pinned buttons unless the box keeps their height as scroll padding.
// The field's foot under the caret counts too, or each new line moves twice.
function keepOffFooter(field: HTMLElement, scroller: HTMLElement): void {
  if (!mediaMatches('(pointer: coarse)')) {
    return;
  }
  const footer =
    footerOver(field, scroller)?.getBoundingClientRect().height ?? 0;
  const { paddingBottom, borderBottomWidth } = getComputedStyle(field);
  const foot =
    (Number.parseFloat(paddingBottom) || 0) +
    (Number.parseFloat(borderBottomWidth) || 0);
  scroller.style.setProperty(
    SCROLL_PADDING,
    footer === 0 ? '' : `${footer / cssZoomOf(scroller) + FIELD_GAP + foot}px`,
  );
}

function caretAtEnd(field: HTMLElement): boolean {
  return (
    (field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement) &&
    field.selectionEnd === field.value.length
  );
}

// A field's ceiling below its own, which `ExpandableTextarea` honours.
export const FIELD_ROOM = '--field-room';

// A tall answer gives up lines, down to two, while that keeps the question and
// its options above the card's buttons.
function fitField(field: HTMLElement, scroller: HTMLElement): void {
  const card = field.closest<HTMLElement>('[data-slot="question-card"]');
  const question = card?.querySelector<HTMLElement>(
    '[data-slot="question-card-question"]',
  );
  if (!(field instanceof HTMLTextAreaElement) || !card || !question) {
    return;
  }
  const typed = field.scrollTop;
  field.style.removeProperty(FIELD_ROOM);
  const zoom = cssZoomOf(scroller);
  const over =
    (card.getBoundingClientRect().bottom -
      question.getBoundingClientRect().top) /
      zoom -
    scroller.clientHeight;
  if (over > 0) {
    const style = getComputedStyle(field);
    const px = (value: string): number => Number.parseFloat(value) || 0;
    const line = px(style.lineHeight) || 20;
    const chrome = px(style.paddingTop) + px(style.paddingBottom);
    const linesIn = (height: number): number =>
      Math.floor((height - chrome) / line);
    const height = field.getBoundingClientRect().height / zoom;
    let lines = linesIn(height - over);
    // A desktop window keeps the field's lines and scrolls the card instead.
    if (lines < 2 && mediaMatches('(pointer: coarse)')) {
      // The question cannot stay too: the field still keeps above the buttons.
      const footer =
        (footerOver(field, scroller)?.getBoundingClientRect().height ?? 0) /
        zoom;
      const above = scroller.clientHeight - footer - FIELD_GAP;
      lines = above < height ? linesIn(above) : 0;
    }
    if (lines >= 2 || (lines === 1 && mediaMatches('(pointer: coarse)'))) {
      field.style.setProperty(FIELD_ROOM, `${lines * line + chrome}px`);
    }
  }
  // Freeing the ceiling for the measurement reset the field's own scroll.
  field.scrollTop =
    field === document.activeElement && caretAtEnd(field)
      ? field.scrollHeight
      : typed;
}

function scrollToField(field: HTMLElement, scroller: HTMLElement): void {
  const room = freeRoom(field, scroller, scroller.clientHeight, FIELD_GAP);
  if (room.bottom <= room.top) {
    return;
  }
  const shown = boxOf(field);
  const box = shown.getBoundingClientRect();
  const under = box.bottom - room.bottom;
  const above = box.top - room.top;
  let move = 0;
  if (box.height > room.bottom - room.top) {
    if (shown !== field || caretAtEnd(field)) {
      move = under;
    } else if (above > 0 || under < 0) {
      move = above;
    }
  } else if (under > 0) {
    move = under;
  } else if (above < 0) {
    move = above;
  }
  if (move !== 0) {
    scroller.scrollTop += move / cssZoomOf(scroller);
  }
}

function bringIntoView(field: HTMLElement, scroller: HTMLElement): void {
  fitField(field, scroller);
  scrollToField(field, scroller);
}

/** Brings the field typed in into view in the card that scrolls `inside`; false when none does. */
export function showTypedField(inside: HTMLElement): boolean {
  const scroller = inside.closest<HTMLElement>(CARD_SCROLLERS);
  const field = scroller === null ? null : typedIn(scroller);
  if (scroller !== null && field !== null) {
    bringIntoView(field, scroller);
  }
  return scroller !== null;
}

// The on-screen keyboard shrinks a card's box from below and a growing field
// reaches down, and the browser leaves what is typed under the pinned buttons.
export function useKeepFieldInView(): (root: HTMLElement | null) => void {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (root === null) {
      return;
    }
    let scroller: HTMLElement | null = null;
    let height = 0;
    let owed = false;
    let frame = 0;
    // A keyboard on its way resizes the box, and the field is brought into view
    // then: moved at the tap too, it would move twice.
    let rising: ReturnType<typeof setTimeout> | undefined;
    const settleFocus = (): void => {
      clearTimeout(rising);
      rising = undefined;
    };
    const typed = (): HTMLElement | null =>
      scroller === null ? null : typedIn(scroller);
    // A field squeezed while typed in gets its lines back once its box has room.
    const giveBackLines = (): void => {
      root.querySelectorAll('textarea').forEach((left) => {
        const box = left.closest<HTMLElement>(CARD_SCROLLERS);
        if (
          box !== null &&
          left !== document.activeElement &&
          left.style.getPropertyValue(FIELD_ROOM) !== ''
        ) {
          fitField(left, box);
        }
      });
    };
    // Scrolling under a finger or a held button would move what it is pressing.
    const press = watchPress(() => {
      if (!owed) {
        return;
      }
      owed = false;
      const field = typed();
      if (field === null) {
        giveBackLines();
      } else if (scroller !== null) {
        bringIntoView(field, scroller);
      }
    });

    const follow = (): void => {
      if (scroller === null) {
        return;
      }
      const before = height;
      height = scroller.clientHeight;
      // A field whose focus still waits was never brought into view.
      const waited = rising !== undefined;
      if (waited) {
        if (height === before) {
          return;
        }
        settleFocus();
      }
      const field = typed();
      if (field === null) {
        if (press.held()) {
          owed = true;
          return;
        }
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(giveBackLines);
        return;
      }
      keepOffFooter(field, scroller);
      // Only a field still in sight before the change: one scrolled away from stays away.
      const room = freeRoom(field, scroller, before);
      const box = boxOf(field).getBoundingClientRect();
      if (!waited && (box.top >= room.bottom || box.bottom <= room.top)) {
        return;
      }
      if (press.held()) {
        owed = true;
        return;
      }
      const target = scroller;
      // Before this frame is painted, or the shrunk box shows once without the
      // field, or with a long one that has yet to give up its lines, and a
      // field that took a line moves in two steps.
      if (height < before) {
        bringIntoView(field, target);
      } else {
        scrollToField(field, target);
      }
      // Out of the observer's callback, since a field given its lines back
      // resizes the watched box.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => bringIntoView(field, target));
    };
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);

    const focused = (event: FocusEvent): void => {
      const target = event.target;
      const box =
        target instanceof Element
          ? target.closest<HTMLElement>(CARD_SCROLLERS)
          : null;
      const field = box === null ? null : typedIn(box);
      if (box === null || field === null) {
        return;
      }
      scroller = box;
      height = box.clientHeight;
      observer?.observe(box);
      observer?.observe(boxOf(field));
      keepOffFooter(field, box);
      settleFocus();
      const show = (): void => {
        if (press.held()) {
          owed = true;
          return;
        }
        bringIntoView(field, box);
      };
      if (focusBringsKeyboard(event)) {
        rising = setTimeout(() => {
          rising = undefined;
          if (typed() === field) {
            show();
          }
        }, KEYBOARD_RISE_MS);
        return;
      }
      show();
    };
    const blurred = (event: FocusEvent): void => {
      if (event.target instanceof HTMLElement && event.target !== scroller) {
        settleFocus();
        observer?.unobserve(boxOf(event.target));
        scroller?.style.removeProperty(SCROLL_PADDING);
      }
    };
    root.addEventListener('focusin', focused);
    root.addEventListener('focusout', blurred);
    return () => {
      press.stop();
      settleFocus();
      cancelAnimationFrame(frame);
      observer?.disconnect();
      root.removeEventListener('focusin', focused);
      root.removeEventListener('focusout', blurred);
    };
  }, [root]);
  return setRoot;
}

/**
 * Shows the answer a card holds while it is sent and after a refusal, when no
 * field is typed in: what stands above it takes room back, and a refusal's
 * reason makes the pinned buttons taller. Kept there until the user moves the
 * card.
 */
export function useKeptAnswerInView(
  kept: 'sending' | 'refused' | null,
): (panel: HTMLElement | null) => void {
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const scroller = panel?.closest<HTMLElement>(CARD_SCROLLERS);
    const field = panel?.querySelector<HTMLElement>(
      'textarea, input[type="password"]',
    );
    if (kept === null || !scroller || !field) {
      return;
    }
    const show = (): void => bringIntoView(field, scroller);
    show();
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(show);
    [scroller, ...scroller.children].forEach((box) => observer?.observe(box));
    const stop = (): void => observer?.disconnect();
    const moves = ['pointerdown', 'wheel', 'keydown'];
    moves.forEach((move) => scroller.addEventListener(move, stop));
    return () => {
      stop();
      moves.forEach((move) => scroller.removeEventListener(move, stop));
    };
  }, [panel, kept]);
  return setPanel;
}
