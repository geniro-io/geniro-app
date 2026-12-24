import { expect, onTestFinished, vi } from 'vitest';

export interface FrozenClock {
  /** The delays of the timers armed with one of the lengths named, in order. */
  armed: number[];
  /** Moves the clock and fires what comes due, oldest first. */
  advance: (ms: number) => void;
}

/**
 * From here on every `setTimeout` of 1 ms or more waits for `advance`, and
 * `Date.now` moves only with it; sockets and child processes stay real. Give a
 * wait under test a length no other timer uses. `vi.restoreAllMocks()` puts
 * the clock back.
 */
export function frozenClock(named: readonly number[]): FrozenClock {
  const armed: number[] = [];
  const pending = new Map<
    ReturnType<typeof setTimeout>,
    { due: number; handler: () => void }
  >();
  const start = Date.now();
  let passed = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => start + passed);
  const real = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(
    (handler: () => void, ms?: number) => {
      if (ms === undefined || ms < 1) {
        return real(handler, ms);
      }
      if (named.includes(ms)) {
        armed.push(ms);
      }
      const handle = real(() => undefined, 0);
      pending.set(handle, { due: passed + ms, handler });
      return handle;
    },
  );
  vi.spyOn(globalThis, 'clearTimeout').mockImplementation((handle) => {
    pending.delete(handle as ReturnType<typeof setTimeout>);
    realClear(handle);
  });
  return {
    armed,
    advance: (ms) => {
      const target = passed + ms;
      for (;;) {
        const next = [...pending.entries()]
          .filter(([, timer]) => timer.due <= target)
          .sort(([, a], [, b]) => a.due - b.due)[0];
        if (next === undefined) {
          break;
        }
        pending.delete(next[0]);
        passed = Math.max(passed, next[1].due);
        next[1].handler();
      }
      passed = target;
    },
  };
}

/**
 * What `answer` settles with, having checked that the `waits`th named wait, of
 * `ms`, held it: nothing settled it 1 ms short of that, and it had not waited
 * on anything shorter.
 */
export async function releasedBy<T>(
  clock: FrozenClock,
  answer: Promise<T>,
  waits: number,
  ms: number,
): Promise<T> {
  let settled = false;
  const watched = answer.finally(() => {
    settled = true;
  });
  watched.catch(() => undefined);
  await vi.waitFor(() => expect(clock.armed).toHaveLength(waits));
  expect(clock.armed.at(-1)).toBe(ms);
  clock.advance(ms - 1);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  expect(settled).toBe(false);
  clock.advance(1);
  return watched;
}

/** Holds a `setTimeout` of exactly `ms` until the returned function fires it; every other timer stays real. */
export function heldTimer(ms: number): () => void {
  let held: (() => void) | undefined;
  const real = globalThis.setTimeout;
  const spy = vi
    .spyOn(globalThis, 'setTimeout')
    .mockImplementation((handler: () => void, delay?: number) => {
      if (delay !== ms) {
        return real(handler, delay);
      }
      held = handler;
      return real(() => undefined, 0);
    });
  onTestFinished(() => {
    spy.mockRestore();
  });
  return () => {
    expect(held).toBeDefined();
    held?.();
  };
}
