import type React from 'react';
import { useLayoutEffect, useRef } from 'react';

import { focusRaisesKeyboard } from '../components/hardware-keyboard';
import { FOCUSABLE_SELECTOR } from '../components/ui/focus-trap';
import { focusOnNothing, focusTakenFrom } from '../components/ui/return-focus';

/** The rows of a conversation that stand for another chat. */
const CHAT_ROW = '[data-slot="manager-chat"], [data-slot="started-work"]';

/**
 * Gives the keyboard to the message box of the chat `around` stands in; a reply
 * box within the conversation is not that box. On a touch screen with no
 * hardware keyboard it is left alone, since focusing it raises the keyboard
 * nobody asked for.
 */
export function focusChatComposer(around: HTMLElement | null): void {
  for (let node = around; node !== null; node = node.parentElement) {
    const field = [
      ...node.querySelectorAll<HTMLElement>('[data-slot="composer-field"]'),
    ].find((found) => found.closest('[data-slot="transcript"]') === null);
    if (field !== undefined) {
      if (!focusRaisesKeyboard(field)) {
        field.focus({ preventScroll: true });
      }
      return;
    }
  }
}

/** Focuses the first control of `row` that takes it; one the layout hides does not. */
function focusInto(row: HTMLElement): boolean {
  return [...row.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].some(
    (control) => {
      control.focus({ preventScroll: true });
      return document.activeElement === control;
    },
  );
}

/**
 * Where the keyboard goes once `part` of a chat's row has lost it, read while
 * the part still stands: its row, else the next row, else the message box.
 */
function nextPlaceOf(part: HTMLElement): () => void {
  const row = part.closest<HTMLElement>(CHAT_ROW);
  const feed = part.closest<HTMLElement>('[data-slot="transcript"]');
  const block = row?.closest<HTMLElement>('[data-slot="started-works"]');
  const run = row?.dataset.run;
  const later = [
    ...(feed ?? document).querySelectorAll<HTMLElement>(CHAT_ROW),
  ].filter(
    (other) =>
      row !== null &&
      (row.compareDocumentPosition(other) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
        0,
  );
  const around = feed?.parentElement ?? part.parentElement;
  return () => {
    // A row drawn anew in the same place, as a finished one is once its chat works again.
    const again = row?.isConnected
      ? row
      : [...(block?.querySelectorAll<HTMLElement>(CHAT_ROW) ?? [])].find(
          (other) => run !== undefined && other.dataset.run === run,
        );
    const taken = [again, ...later].some(
      (other) => other?.isConnected === true && focusInto(other),
    );
    if (!taken) {
      focusChatComposer(around);
    }
  };
}

/**
 * Keeps the keyboard's place when a part of a chat's row (the row itself, its
 * question, its reply box) goes while it holds focus: the browser would drop
 * focus to the page.
 */
export function useRowFocusKeeper(
  ref: React.RefObject<HTMLElement | null>,
): void {
  const heldRef = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const part = ref.current;
    if (part === null) {
      return;
    }
    heldRef.current = part.contains(document.activeElement)
      ? document.activeElement
      : null;
    const onFocusIn = (event: FocusEvent): void => {
      heldRef.current = event.target as Element;
    };
    const onFocusOut = (event: FocusEvent): void => {
      const to = event.relatedTarget;
      if (to instanceof Node && part.contains(to)) {
        return;
      }
      const from = event.target as Element;
      queueMicrotask(() => {
        if (!focusTakenFrom(from)) {
          heldRef.current = null;
        }
      });
    };
    part.addEventListener('focusin', onFocusIn);
    part.addEventListener('focusout', onFocusOut);
    return () => {
      part.removeEventListener('focusin', onFocusIn);
      part.removeEventListener('focusout', onFocusOut);
      if (heldRef.current === null && !part.contains(document.activeElement)) {
        return;
      }
      const go = nextPlaceOf(part);
      queueMicrotask(() => {
        if (focusOnNothing(document.activeElement)) {
          go();
        }
      });
    };
  }, [ref]);
  // A control that left a part which stays: the reply box once the reply is sent.
  useLayoutEffect(() => {
    const part = ref.current;
    if (
      part !== null &&
      heldRef.current?.isConnected === false &&
      focusOnNothing(document.activeElement)
    ) {
      heldRef.current = null;
      nextPlaceOf(part)();
    }
  });
}
