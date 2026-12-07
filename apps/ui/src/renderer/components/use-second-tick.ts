import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * One re-render a second, for as long as `active`.
 *
 * A live readout owns its own ticking rather than being repainted from above —
 * the transcript's live rows follow the same rule, and a clock driven from a
 * parent repaints every sibling once a second to move one number.
 *
 * Shared rather than copied because the header's thread total and a card's
 * per-agent figure are the same quantity at two scopes: two intervals is how
 * they would come to disagree about when a second has passed.
 */
export function useSecondTick(active: boolean): void {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!active) {
      return;
    }
    const id = window.setInterval(() => tick((n) => n + 1), 1_000);
    return () => window.clearInterval(id);
  }, [active]);
}

const clockListeners = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | null = null;
let clockNow = Date.now();

function subscribeClock(listener: () => void): () => void {
  clockListeners.add(listener);
  if (clockTimer === null) {
    clockNow = Date.now();
    clockTimer = setInterval(() => {
      clockNow = Date.now();
      for (const each of [...clockListeners]) {
        each();
      }
    }, 1_000);
  }
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && clockTimer !== null) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  };
}

const subscribeNothing = (): (() => void) => () => undefined;

/**
 * What a live readout shows of the time, read once a second for as long as
 * `active`: its caller redraws only when that changes, so a figure drawn in
 * minutes redraws once a minute. `read` must answer a primitive. Every clock
 * shares one second, so two readouts never disagree about when it passed.
 */
export function useSecondClock<F>(
  active: boolean,
  read: (now: number) => F,
): F {
  return useSyncExternalStore(active ? subscribeClock : subscribeNothing, () =>
    read(active && clockTimer !== null ? clockNow : Date.now()),
  );
}
