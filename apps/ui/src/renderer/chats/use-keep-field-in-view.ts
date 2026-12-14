import { type RefObject, useLayoutEffect } from 'react';

import { cssZoomOf } from '../components/ui/css-zoom';
import { takesTyping } from '../components/use-soft-keyboard-open';
import { watchPress } from '../components/watch-press';

const FOOTER = '[data-slot="transcript-card-footer"]';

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

function caretAtEnd(field: HTMLElement): boolean {
  return (
    (field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement) &&
    field.selectionEnd === field.value.length
  );
}

function bringIntoView(field: HTMLElement, scroller: HTMLElement): void {
  const room = freeRoom(field, scroller, scroller.clientHeight, FIELD_GAP);
  if (room.bottom <= room.top) {
    return;
  }
  const box = field.getBoundingClientRect();
  const under = box.bottom - room.bottom;
  const above = box.top - room.top;
  let move = 0;
  if (box.height > room.bottom - room.top) {
    if (caretAtEnd(field)) {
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

// The on-screen keyboard shrinks a docked card from below, and the browser
// leaves the field being typed in under the card's pinned buttons.
export function useKeepFieldInView(
  dockRef: RefObject<HTMLElement | null>,
): void {
  useLayoutEffect(() => {
    const dock = dockRef.current;
    const scroller = dock?.querySelector<HTMLElement>(
      '[data-slot="pinned-request-cards"]',
    );
    if (!dock || !scroller) {
      return;
    }
    let height = scroller.clientHeight;
    let owed = false;
    // Scrolling under a finger or a held button would move what it is pressing.
    const press = watchPress(() => {
      const field = owed ? typedIn(scroller) : null;
      owed = false;
      if (field !== null) {
        bringIntoView(field, scroller);
      }
    });

    const follow = (): void => {
      const before = height;
      height = scroller.clientHeight;
      const field = typedIn(scroller);
      if (field === null) {
        return;
      }
      // Only a field still in sight before the change: one scrolled away from stays away.
      const room = freeRoom(field, scroller, before);
      const box = field.getBoundingClientRect();
      if (box.top >= room.bottom || box.bottom <= room.top) {
        return;
      }
      if (press.held()) {
        owed = true;
        return;
      }
      bringIntoView(field, scroller);
    };
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
    observer?.observe(scroller);

    const focused = (): void => {
      const field = typedIn(scroller);
      if (field === null) {
        return;
      }
      observer?.observe(field);
      if (press.held()) {
        owed = true;
        return;
      }
      bringIntoView(field, scroller);
    };
    const blurred = (event: FocusEvent): void => {
      if (event.target instanceof HTMLElement && event.target !== scroller) {
        observer?.unobserve(event.target);
      }
    };
    dock.addEventListener('focusin', focused);
    dock.addEventListener('focusout', blurred);
    return () => {
      press.stop();
      observer?.disconnect();
      dock.removeEventListener('focusin', focused);
      dock.removeEventListener('focusout', blurred);
    };
  }, [dockRef]);
}
