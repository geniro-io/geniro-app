import { type RefObject, useLayoutEffect, useRef } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import { takesTyping } from '../components/use-soft-keyboard-open';

/** How long a press may have been on its way to the card that stood there before. */
export const PRESS_ON_ITS_WAY_MS = 500;
/** The longest an answer takes to put its card away; an older press asked for no other card. */
const ANSWERED_WITHIN_MS = 5_000;

/**
 * Tells a card the user brought on screen (an answer, an arrow, the line) from
 * one that took the place by itself. What was pressed for the card before must
 * answer nothing on the new one, so the latter takes no press and no key at first.
 */
export function useUnaskedCard(
  cards: RefObject<HTMLElement | null>,
  /** The card on screen, or the line the cards are folded to. */
  onScreen: string,
): {
  asked: () => boolean;
  ask: () => void;
  unask: () => void;
  onPointerDownCapture: (event: React.PointerEvent) => void;
  onMouseDownCapture: (event: React.MouseEvent) => void;
  onClickCapture: (event: React.MouseEvent) => void;
  onKeyDownCapture: (event: React.KeyboardEvent) => void;
} {
  const askedAt = useRef(Number.NEGATIVE_INFINITY);
  const cameAt = useRef(Number.NEGATIVE_INFINITY);
  const pressedTooSoon = useRef(false);
  const was = useRef(onScreen);

  const asked = useLatestCallback(
    () => Date.now() - askedAt.current < ANSWERED_WITHIN_MS,
    [],
  );
  const ask = useLatestCallback(() => {
    askedAt.current = Date.now();
  }, []);
  const unask = useLatestCallback(() => {
    askedAt.current = Number.NEGATIVE_INFINITY;
  }, []);

  useLayoutEffect(() => {
    if (was.current === onScreen) {
      return;
    }
    was.current = onScreen;
    if (asked()) {
      // One answer can change the card twice before it is painted.
      queueMicrotask(unask);
    } else {
      cameAt.current = Date.now();
    }
  }, [onScreen, asked, unask]);

  const tooSoon = (event: React.SyntheticEvent): boolean =>
    Date.now() - cameAt.current < PRESS_ON_ITS_WAY_MS &&
    event.target instanceof Node &&
    cards.current?.contains(event.target) === true;
  const drop = (event: React.SyntheticEvent): void => {
    event.preventDefault();
    event.stopPropagation();
  };

  return {
    asked,
    ask,
    unask,
    onPointerDownCapture: (event) => {
      pressedTooSoon.current = tooSoon(event);
    },
    // Or the control pressed takes the focus, and the next Enter answers.
    onMouseDownCapture: (event) => {
      if (pressedTooSoon.current || tooSoon(event)) {
        drop(event);
      }
    },
    onClickCapture: (event) => {
      const early = pressedTooSoon.current || tooSoon(event);
      pressedTooSoon.current = false;
      if (early) {
        drop(event);
      } else {
        ask();
      }
    },
    onKeyDownCapture: (event) => {
      pressedTooSoon.current = false;
      if (tooSoon(event) && !takesTyping(event.target as Element)) {
        drop(event);
      } else if (event.key === 'Enter') {
        ask();
      }
    },
  };
}
