import { useEffect, useRef, useState } from 'react';

/** How long a phrase must stand before a line that said nothing takes it up. */
export const PHRASE_SHOW_AFTER_MS = 800;

/** How long a line keeps its phrase once nothing is named any more. */
export const PHRASE_HOLD_MS = 1500;

/** The least time one phrase stands before another replaces it. */
export const PHRASE_MIN_MS = 1000;

/**
 * A live phrase ("running Bash") as a line can show it without jumping: a tool
 * that returns at once never flashes in, a phrase stays a moment after its tool
 * returns, and one phrase stands a moment before the next replaces it, so a
 * run of short commands reads as one steady line.
 */
export function useSteadyPhrase(phrase: string | null): string | null {
  const [shown, setShown] = useState(phrase);
  const shownSince = useRef(Date.now());
  useEffect(() => {
    if (phrase === shown) {
      return;
    }
    const delay =
      shown === null
        ? PHRASE_SHOW_AFTER_MS
        : phrase === null
          ? PHRASE_HOLD_MS
          : Math.max(0, PHRASE_MIN_MS - (Date.now() - shownSince.current));
    const timer = setTimeout(() => {
      shownSince.current = Date.now();
      setShown(phrase);
    }, delay);
    return () => clearTimeout(timer);
  }, [phrase, shown]);
  return shown;
}
