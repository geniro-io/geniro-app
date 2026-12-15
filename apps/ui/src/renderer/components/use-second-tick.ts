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

/**
 * The time a live readout draws, as of the last whole second, redrawing its
 * caller once a second for as long as `active`.
 *
 * Every live counter in the renderer reads its time here and never from
 * `Date.now()` in render: a render for another reason (a streamed delta, a
 * rotating word, a parent) would then flip a digit between two ticks, and a
 * counter with an interval of its own would flip it on its own phase. All
 * subscribers share one timer, armed for the next whole second of the wall
 * clock and re-armed from the clock after each tick, so a late tick delays one
 * digit and never moves the next one. Nothing is armed while the window is
 * hidden; it wakes once, with the right time, when it is shown again.
 *
 * The value is floored, so `now - since` never steps back; a counter's first
 * digit can stand for up to two seconds, since its start rarely lands on the
 * grid.
 */
export function useSecondNow(active: boolean): number {
  return useSyncExternalStore(
    active ? subscribeClock : subscribeNothing,
    wholeSecond,
  );
}

/**
 * What a live readout shows of the time, read once a second for as long as
 * `active`: its caller redraws only when that changes, so a figure drawn in
 * minutes redraws once a minute. `read` must answer a primitive and takes the
 * same `now` as {@link useSecondNow}.
 */
export function useSecondClock<F>(
  active: boolean,
  read: (now: number) => F,
): F {
  return useSyncExternalStore(active ? subscribeClock : subscribeNothing, () =>
    read(wholeSecond()),
  );
}
