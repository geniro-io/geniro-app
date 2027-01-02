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

/** Called while the docked card on screen holds an answer the user sent; what it returns says it no longer does. */
export const DockAnsweredContext = createContext<(() => () => void) | null>(
  null,
);

/** When a dock went with a card on it, by the chat column it stood in: the next one there may come under the same press. */
const leftAt = new WeakMap<
  HTMLElement,
  { thread: string | null; at: number }
>();

export interface PressGuard {
  onPointerDownCapture: (event: React.PointerEvent) => void;
  onMouseDownCapture: (event: React.MouseEvent) => void;
  onClickCapture: (event: React.MouseEvent) => void;
  onKeyDownCapture: (event: React.KeyboardEvent) => void;
}

/** Drops each press and key on a card that came too soon for it, and a held Enter or Space on it at any time. */
export function usePressGuard(
  tooSoon: (event: React.SyntheticEvent) => boolean,
  onCard: (event: React.SyntheticEvent) => boolean,
): PressGuard {
  const pressedTooSoon = useRef(false);
  const drop = (event: React.SyntheticEvent): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  return {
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
      const types = takesTyping(event.target as Element);
      const enters = event.key === 'Enter' || event.key === ' ';
      if (
        (tooSoon(event) && (!types || event.key === 'Enter')) ||
        (event.repeat && enters && !types && onCard(event))
      ) {
        drop(event);
      }
    },
  };
}

/**
 * Keeps what was pressed for one card from answering the next. A card takes no
 * press and no key for its first moment, whoever put the one before away: when
 * two devices answer at once, which answer was taken is known only later. Only
 * a card the user went to, by an arrow, the line, the fold or a press elsewhere
 * in the chat, answers at once. A held key never answers.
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
  /** Whether the user asked for the card being drawn now, or answered the one before: a control of it takes the focus. */
  asked: () => boolean;
  /** Runs a press of the user's that changes the card. */
  bring: (press: () => void) => void;
  /** The line was pressed under a phone's keyboard: its card comes once that is away. */
  bringAfterKeyboard: () => void;
  answered: () => () => void;
} & PressGuard {
  const thread = useContext(ThreadUiMemoryContext);
  const was = useRef(onScreen);
  const cause = useRef<'brought' | 'answered' | null>(null);
  const pressing = useRef(false);
  const afterKeyboard = useRef(false);
  const answeredCards = useRef(new Set<string>());
  const cameAt = useRef(Number.NEGATIVE_INFINITY);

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
      if (was.current !== FOLDED) {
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
    const opened = afterKeyboard.current && before === FOLDED;
    afterKeyboard.current = false;
    if (
      opened ||
      pressing.current ||
      bringing?.current === true ||
      onScreen === revealed
    ) {
      cause.current = 'brought';
    } else if (answeredCards.current.has(before) && !waiting.includes(before)) {
      cause.current ??= 'answered';
    }
    // One press can change the card twice before it is painted.
    queueMicrotask(() => {
      cause.current = null;
    });
    cameAt.current =
      cause.current === 'brought' ? Number.NEGATIVE_INFINITY : Date.now();
  }, [onScreen]);

  const onCard = (event: React.SyntheticEvent): boolean =>
    event.target instanceof Node &&
    cards.current?.contains(event.target) === true;
  const tooSoon = (event: React.SyntheticEvent): boolean =>
    Date.now() - cameAt.current < PRESS_ON_ITS_WAY_MS && onCard(event);

  return {
    asked: useLatestCallback(() => cause.current !== null, []),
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
    ...usePressGuard(tooSoon, onCard),
  };
}

/** Now, when the card that went at `at` may still have a press on its way; long ago otherwise. */
function stillOnItsWay(at: number): number {
  return Date.now() - at < PRESS_ON_ITS_WAY_MS
    ? Date.now()
    : Number.NEGATIVE_INFINITY;
}
