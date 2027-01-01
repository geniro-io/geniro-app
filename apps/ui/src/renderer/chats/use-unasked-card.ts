import {
  createContext,
  type RefObject,
  useContext,
  useLayoutEffect,
  useRef,
} from 'react';
import { flushSync } from 'react-dom';

import { useLatestCallback } from '../components/use-latest-callback';
import { takesTyping } from '../components/use-soft-keyboard-open';
import { ThreadUiMemoryContext } from './thread-ui-memory';

/** How long a press may have been on its way to the card that stood there before. */
export const PRESS_ON_ITS_WAY_MS = 500;
/** What is on screen in place of a card while the dock is folded to its line. */
export const FOLDED = '';

/** Told as the user answers the docked card on screen; what it returns takes that back when the answer did not go through. */
export const DockAnsweredContext = createContext<(() => () => void) | null>(
  null,
);

/** When a dock went with a card the user had not answered, by the chat column it stood in: the next one there may come under the same press. */
const leftAt = new WeakMap<
  HTMLElement,
  { thread: string | null; at: number }
>();

/**
 * Tells a card the user brought on screen from one that took the place by
 * itself. The user did only when they answered the card before, or while
 * `bring` runs their own press of an arrow, the line or the fold; whatever
 * else they pressed, a card that changed for any other reason came by itself.
 * What was pressed for the card before must answer nothing on that one, so it
 * takes no press and no key at first.
 */
export function useUnaskedCard(
  cards: RefObject<HTMLElement | null>,
  {
    onScreen,
    waiting,
    revealed,
    bringing,
  }: {
    /** The card on screen, or `FOLDED`. */
    onScreen: string;
    /** Every card that still waits, on screen or not. */
    waiting: readonly string[];
    /** The card a press elsewhere in the chat asked for. */
    revealed: string | null;
    /** True while a press outside the dock opens one of its cards. */
    bringing: RefObject<boolean> | undefined;
  },
): {
  /** Whether the user caused the change of card being drawn now. */
  asked: () => boolean;
  /** Runs a press of the user's that changes the card. */
  bring: (press: () => void) => void;
  /** The line was pressed under a phone's keyboard: its card comes once that is away. */
  bringAfterKeyboard: () => void;
  answered: () => () => void;
  onPointerDownCapture: (event: React.PointerEvent) => void;
  onMouseDownCapture: (event: React.MouseEvent) => void;
  onClickCapture: (event: React.MouseEvent) => void;
  onKeyDownCapture: (event: React.KeyboardEvent) => void;
} {
  const thread = useContext(ThreadUiMemoryContext);
  const was = useRef(onScreen);
  const byUser = useRef(false);
  const pressing = useRef(false);
  const afterKeyboard = useRef(false);
  const answeredCards = useRef(new Set<string>());
  const cameAt = useRef(Number.NEGATIVE_INFINITY);
  const pressedTooSoon = useRef(false);

  useLayoutEffect(() => {
    const column = cards.current?.closest<HTMLElement>(
      '[data-slot="pinned-request"]',
    )?.parentElement;
    if (!column) {
      return;
    }
    const left = leftAt.get(column);
    if (left?.thread === thread) {
      cameAt.current = Math.max(cameAt.current, stillOnItsWay(left.at));
    }
    return () => {
      if (was.current !== FOLDED && !answeredCards.current.has(was.current)) {
        leftAt.set(column, { thread, at: Date.now() });
      }
    };
  }, [cards, thread]);

  useLayoutEffect(() => {
    const before = was.current;
    if (before === onScreen) {
      return;
    }
    was.current = onScreen;
    const answered =
      answeredCards.current.has(before) && !waiting.includes(before);
    if (answered) {
      answeredCards.current.delete(before);
    }
    const opened = afterKeyboard.current && before === FOLDED;
    afterKeyboard.current = false;
    if (
      answered ||
      opened ||
      pressing.current ||
      bringing?.current === true ||
      onScreen === revealed
    ) {
      byUser.current = true;
      // One press can change the card twice before it is painted.
      queueMicrotask(() => {
        byUser.current = false;
      });
    }
    cameAt.current = byUser.current ? Number.NEGATIVE_INFINITY : Date.now();
  }, [onScreen]);

  const tooSoon = (event: React.SyntheticEvent): boolean =>
    Date.now() - cameAt.current < PRESS_ON_ITS_WAY_MS &&
    event.target instanceof Node &&
    cards.current?.contains(event.target) === true;
  const drop = (event: React.SyntheticEvent): void => {
    event.preventDefault();
    event.stopPropagation();
  };

  return {
    asked: useLatestCallback(() => byUser.current, []),
    bring: (press) => {
      pressing.current = true;
      try {
        flushSync(press);
      } finally {
        pressing.current = false;
      }
    },
    bringAfterKeyboard: () => {
      afterKeyboard.current = true;
    },
    answered: useLatestCallback(() => {
      const card = onScreen;
      answeredCards.current.add(card);
      return () => {
        answeredCards.current.delete(card);
      };
    }, []),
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
      }
    },
    onKeyDownCapture: (event) => {
      pressedTooSoon.current = false;
      if (tooSoon(event) && !takesTyping(event.target as Element)) {
        drop(event);
      }
    },
  };
}

/** Now, when the card that went at `at` may still have a press on its way; long ago otherwise. */
function stillOnItsWay(at: number): number {
  return Date.now() - at < PRESS_ON_ITS_WAY_MS
    ? Date.now()
    : Number.NEGATIVE_INFINITY;
}
