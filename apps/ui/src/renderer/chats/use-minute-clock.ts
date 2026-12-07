import { useEffect, useReducer } from 'react';

import type { LiveValue } from '../components/live-value';

export const CLOCK_TICK_MS = 60_000;
export const CLOCK_WAITS_FOR_TYPING_MS = 3_000;

/**
 * Redraws its caller once a minute while `active`, so relative times ("3m")
 * keep moving — though never within a few seconds of a change to `typing`: the
 * redraw reaches the whole transcript, and a key pressed during it waits.
 */
export function useMinuteClock(
  active: boolean,
  typing: LiveValue<string>,
): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!active) {
      return;
    }
    let typedAt = Number.NEGATIVE_INFINITY;
    const offTyping = typing.subscribe(() => {
      typedAt = Date.now();
    });
    let timer: ReturnType<typeof setTimeout>;
    const tick = (): void => {
      const quietIn = typedAt + CLOCK_WAITS_FOR_TYPING_MS - Date.now();
      if (quietIn > 0) {
        timer = setTimeout(tick, quietIn);
        return;
      }
      bump();
      timer = setTimeout(tick, CLOCK_TICK_MS);
    };
    timer = setTimeout(tick, CLOCK_TICK_MS);
    return () => {
      offTyping();
      clearTimeout(timer);
    };
  }, [active, typing]);
}
