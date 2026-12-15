import { vi } from 'vitest';

export const WHOLE_SECOND = Date.parse('2026-12-14T10:00:00.000Z');

/** Freezes `Date` on a whole second, where the shared second clock and `Date.now()` agree. */
export function pinWholeSecond(): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(WHOLE_SECOND);
}
