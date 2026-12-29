import { useLayoutEffect, useRef, useState } from 'react';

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
/** The air over a question's tabs, or the question, scrolled to the card's top. */
const QUESTION_GAP = 4;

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
/** The height of the card's pinned buttons, which a pinned answer field stands on. */
const CARD_BUTTONS = '--card-buttons';

/** Whether the field stands on the card's buttons while the question scrolls above it (`approval-card.tsx`). */
const standsOnButtons = (field: HTMLElement): boolean =>
  field.closest('[data-answering] [data-slot="answer-field"]') !== null;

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
  const buttons = footer / cssZoomOf(scroller);
  scroller.style.setProperty(
    SCROLL_PADDING,
    footer === 0 ? '' : `${buttons + FIELD_GAP + foot}px`,
  );
  scroller.style.setProperty(CARD_BUTTONS, `${buttons}px`);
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

function linesOf(field: HTMLElement): {
  fitting: (height: number) => number;
  height: (lines: number) => number;
} {
  const style = getComputedStyle(field);
  const px = (value: string): number => Number.parseFloat(value) || 0;
  const line = px(style.lineHeight) || 20;
  const chrome = px(style.paddingTop) + px(style.paddingBottom);
  return {
    fitting: (height) => Math.floor((height - chrome) / line),
    height: (lines) => lines * line + chrome,
  };
}

// A tall answer gives up lines, down to two, while that keeps the question and
// its options above the card's buttons. One that stands on them takes half the
// room above, and the question scrolls in the rest.
function fitField(field: HTMLElement, scroller: HTMLElement): void {
  if (standsOnButtons(field)) {
    const buttons =
      footerOver(field, scroller)?.getBoundingClientRect().height ?? 0;
    const room = scroller.clientHeight - buttons / cssZoomOf(scroller);
    const lines = linesOf(field);
    field.style.setProperty(
      FIELD_ROOM,
      `${lines.height(Math.max(1, lines.fitting(room / 2)))}px`,
    );
    return;
  }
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
    const { fitting: linesIn, height: heightOf } = linesOf(field);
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
      field.style.setProperty(FIELD_ROOM, `${heightOf(lines)}px`);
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

/**
 * Scrolls the card above its pinned answer field to the tabs over the question,
 * or to the question: what does not fit is the end, under the field. Done as the
 * keyboard opens and never while typing, so nothing moves then.
 */
function showQuestion(field: HTMLElement, scroller: HTMLElement): void {
  const card = field.closest('[data-slot="question-card"]');
  const first =
    card?.querySelector('[role="tab"]') ??
    card?.querySelector('[data-slot="question-card-question"]');
  if (first) {
    scroller.scrollTop +=
      (first.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top) /
        cssZoomOf(scroller) -
      QUESTION_GAP;
  }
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
// `answering` pins a question's field on the card's buttons: nothing is
// scrolled to it then, only the question into the room above it.
export function useKeepFieldInView(
  answering = false,
): (root: HTMLElement | null) => void {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const settle = useRef<(answering: boolean) => void>(() => {});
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
    let pinned: HTMLElement | null = null;
    let stays = false;
    const showPinned = (field: HTMLElement, box: HTMLElement): void => {
      keepOffFooter(field, box);
      fitField(field, box);
      if (!stays) {
        showQuestion(field, box);
      }
    };
    const stay = (): void => {
      stays = true;
    };
    settle.current = (up) => {
      const field = typed();
      if (up) {
        if (scroller !== null && field !== null && standsOnButtons(field)) {
          settleFocus();
          pinned = field;
          stays = false;
          showPinned(field, scroller);
        }
        return;
      }
      const left = pinned;
      const box = scroller;
      pinned = null;
      if (left !== null && box !== null) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (box.contains(left)) {
            bringIntoView(left, box);
          }
        });
      }
    };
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
      if (pinned !== null && pinned === typed()) {
        showPinned(pinned, scroller);
        return;
      }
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
    const stayOn = ['input', 'touchmove', 'wheel'];
    stayOn.forEach((type) =>
      root.addEventListener(type, stay, { passive: true }),
    );
    return () => {
      press.stop();
      settleFocus();
      cancelAnimationFrame(frame);
      observer?.disconnect();
      root.removeEventListener('focusin', focused);
      root.removeEventListener('focusout', blurred);
      stayOn.forEach((type) => root.removeEventListener(type, stay));
    };
  }, [root]);
  useLayoutEffect(() => settle.current(answering), [answering]);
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
