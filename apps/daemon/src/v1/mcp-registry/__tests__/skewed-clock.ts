import { vi } from 'vitest';

/** Moves the clock `Date.now` reads; `by` jumps it forward from then on. Undone by `vi.restoreAllMocks`. */
export function skewedClock(): { by(ms: number): void } {
  const real = Date.now.bind(Date);
  let skew = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => real() + skew);
  return {
    by: (ms) => {
      skew = ms;
    },
  };
}
