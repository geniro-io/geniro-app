import { type RefObject, useLayoutEffect } from 'react';

import { cssZoomOf } from '../components/ui/css-zoom';
import { takesTyping } from '../components/use-soft-keyboard-open';

const FOOTER = '[data-slot="transcript-card-footer"]';

/** The pinned buttons of the card holding `field`; they lie over the foot of the scroller. */
function footerOver(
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

/** The part of the scroller the field can be read in, in viewport pixels, were it `height` tall. */
function freeRoom(
  field: HTMLElement,
  scroller: HTMLElement,
  height: number,
): { top: number; bottom: number } {
  const { top } = scroller.getBoundingClientRect();
  const footer =
    footerOver(field, scroller)?.getBoundingClientRect().height ?? 0;
  return { top, bottom: top + height * cssZoomOf(scroller) - footer };
}

function caretAtEnd(field: HTMLElement): boolean {
  return (
    (field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement) &&
    field.selectionEnd === field.value.length
  );
}

function bringIntoView(field: HTMLElement, scroller: HTMLElement): void {
  const room = freeRoom(field, scroller, scroller.clientHeight);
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

/**
 * Keeps a field typed in inside a docked card clear of that card's pinned
 * buttons: the on-screen keyboard shrinks the card from below, and the browser
 * leaves the field where it was.
 */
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
    let pressing = false;
    let owed = false;
    let release: ReturnType<typeof setTimeout> | undefined;

    const follow = (): void => {
      const before = height;
      height = scroller.clientHeight;
      const field = typedIn(scroller);
      if (field === null || pressing) {
        return;
      }
      // Only a field still in sight before the change: one scrolled away from stays away.
      const room = freeRoom(field, scroller, before);
      const box = field.getBoundingClientRect();
      if (box.top < room.bottom && box.bottom > room.top) {
        bringIntoView(field, scroller);
      }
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
      if (pressing) {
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
    // Scrolling under a finger or a held button would move what it is pressing.
    const press = (): void => {
      pressing = true;
    };
    const lift = (): void => {
      clearTimeout(release);
      release = setTimeout(() => {
        pressing = false;
        const field = owed ? typedIn(scroller) : null;
        owed = false;
        if (field !== null) {
          bringIntoView(field, scroller);
        }
      }, 0);
    };
    dock.addEventListener('focusin', focused);
    dock.addEventListener('focusout', blurred);
    document.addEventListener('mousedown', press, true);
    document.addEventListener('mouseup', lift, true);
    return () => {
      clearTimeout(release);
      observer?.disconnect();
      dock.removeEventListener('focusin', focused);
      dock.removeEventListener('focusout', blurred);
      document.removeEventListener('mousedown', press, true);
      document.removeEventListener('mouseup', lift, true);
    };
  }, [dockRef]);
}
