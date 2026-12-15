import { useSyncExternalStore } from 'react';

const SECOND_MS = 1_000;

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let notified = 0;

const hidden = (): boolean => document.visibilityState === 'hidden';

/** The wall clock rounded down to a whole second: every readout shares it between two ticks. */
function wholeSecond(): number {
  return Math.floor(Date.now() / SECOND_MS) * SECOND_MS;
}

function arm(): void {
  if (timer !== null || listeners.size === 0 || hidden()) {
    return;
  }
  timer = setTimeout(fire, SECOND_MS - (Date.now() % SECOND_MS));
}

function wake(): void {
  notified = wholeSecond();
  for (const each of [...listeners]) {
    each();
  }
}

function fire(): void {
  timer = null;
  if (wholeSecond() !== notified) {
    wake();
  }
  arm();
}

function onVisibilityChange(): void {
  if (hidden()) {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    return;
  }
  wake();
  arm();
}

function subscribeClock(listener: () => void): () => void {
  if (listeners.size === 0) {
    notified = wholeSecond();
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  listeners.add(listener);
  arm();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  };
}

const subscribeNothing = (): (() => void) => () => undefined;

/** The wall clock floored to the shared whole second, redrawing its caller once a second while `active`. */
export function useSecondNow(active: boolean): number {
  return useSyncExternalStore(
    active ? subscribeClock : subscribeNothing,
    wholeSecond,
  );
}

/** `read` of the shared second, redrawing its caller only when that primitive changes, while `active`. */
export function useSecondClock<F>(
  active: boolean,
  read: (now: number) => F,
): F {
  return useSyncExternalStore(active ? subscribeClock : subscribeNothing, () =>
    read(wholeSecond()),
  );
}
