import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import { takesTyping } from '../components/use-soft-keyboard-open';

/** How long a card is left alone before another takes its place: enough to put a phone's keyboard away and press Send. */
export const LEFT_ALONE_MS = 2_000;
const LOOK_AGAIN_MS = 250;

const HANDLING = [
  'pointerdown',
  'pointermove',
  'touchmove',
  'wheel',
  'scroll',
  'keydown',
  'input',
  'focusout',
];

/** Whether the user types in `box` or handles it: a finger on it, or a press, a scroll or a key a moment ago. */
function useInUse(
  box: RefObject<HTMLElement | null>,
  watched: boolean,
): () => boolean {
  const handledAt = useRef(Number.NEGATIVE_INFINITY);
  const held = useRef(false);
  useLayoutEffect(() => {
    const element = box.current;
    if (!watched || element === null) {
      return;
    }
    const handled = (): void => {
      handledAt.current = Date.now();
    };
    const touched = (): void => {
      held.current = true;
      handled();
    };
    const lifted = (event: TouchEvent): void => {
      if (held.current) {
        held.current = event.touches.length > 0;
        handled();
      }
    };
    const passive = { capture: true, passive: true };
    HANDLING.forEach((type) =>
      element.addEventListener(type, handled, passive),
    );
    element.addEventListener('touchstart', touched, passive);
    document.addEventListener('touchend', lifted, passive);
    document.addEventListener('touchcancel', lifted, passive);
    return () => {
      held.current = false;
      HANDLING.forEach((type) =>
        element.removeEventListener(type, handled, passive),
      );
      element.removeEventListener('touchstart', touched, passive);
      document.removeEventListener('touchend', lifted, passive);
      document.removeEventListener('touchcancel', lifted, passive);
    };
  }, [box, watched]);
  return useLatestCallback(() => {
    const focused = document.activeElement;
    return (
      held.current ||
      Date.now() - handledAt.current < LEFT_ALONE_MS ||
      (takesTyping(focused) && box.current?.contains(focused) === true)
    );
  }, []);
}

/**
 * The Manager's own card that arrives while a card of another chat is open
 * takes its place: at once, or, when the user types in the open card or handles
 * it, as soon as they leave it alone or it goes with its answer.
 */
export function useOwnCardFirst(
  dock: RefObject<HTMLElement | null>,
  {
    own,
    others,
    shownId,
    onYield,
  }: {
    own: readonly string[];
    /** The cards of other chats while they have the place; null while they do not. */
    others: readonly string[] | null;
    shownId: string | undefined;
    /** `answered`: the card in hand went with its answer, rather than being left. */
    onYield: (answered: boolean) => void;
  },
): void {
  const open = others !== null;
  const inUse = useInUse(dock, open);
  const giveWay = useLatestCallback(onYield, []);
  const known = useRef(own);
  const [waitsFor, setWaitsFor] = useState<string | null>(null);

  useLayoutEffect(() => {
    const arrived = own.some((id) => !known.current.includes(id));
    known.current = own;
    if (others === null || own.length === 0) {
      setWaitsFor(null);
    } else if (waitsFor !== null && !others.includes(waitsFor)) {
      giveWay(true);
    } else if (arrived && inUse()) {
      setWaitsFor((card) => card ?? shownId ?? null);
    } else if (arrived) {
      giveWay(false);
    }
  }, [own.join(' '), others?.join(' '), waitsFor]);

  useEffect(() => {
    if (waitsFor === null) {
      return;
    }
    const look = setInterval(() => {
      if (!inUse()) {
        giveWay(false);
      }
    }, LOOK_AGAIN_MS);
    return () => clearInterval(look);
  }, [waitsFor, inUse, giveWay]);
}
