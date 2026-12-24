import { inspect } from 'node:util';

import { afterAll, aroundEach, expect, vi } from 'vitest';

export const HEARTBEAT_MS = 50;
const LIMIT_MS = 5_000;
/** The longest delay a timer takes. */
const NEVER_MS = 2 ** 31 - 1;

// Taken before a spec can fake them.
const { setInterval, clearInterval } = globalThis;

/**
 * A body the limit gives up on never reaches its own cleanup, so the clock it
 * faked is put back here: the next test would otherwise wrap the fake one.
 */
function restoreRealClock(): void {
  vi.useRealTimers();
  for (const timer of [
    Date.now,
    globalThis.setTimeout,
    globalThis.clearTimeout,
    globalThis.setInterval,
    globalThis.clearInterval,
  ]) {
    if (vi.isMockFunction(timer)) {
      timer.mockRestore();
    }
  }
}

/** What a wait shares with the test it runs in. */
export class TestSpan {
  over = false;
  /** What the test's latest wait last failed with. */
  unmet: Error | undefined;
  readonly end: () => void;
  readonly ended: Promise<void>;

  constructor() {
    let settle = (): void => {};
    this.ended = new Promise((resolve) => {
      settle = resolve;
    });
    this.end = () => {
      this.over = true;
      settle();
    };
  }
}

/** Rejects, after `onTimeout`, once `run` is still not done after `limitMs` worth of this process's own heartbeats. */
export async function withinHeartbeats(
  run: () => Promise<void>,
  limitMs: number,
  heartbeatMs: number,
  onTimeout: (error: Error) => void = () => {},
): Promise<void> {
  let watch: ReturnType<typeof setInterval> | undefined;
  const hung = new Promise<never>((_resolve, reject) => {
    let heartbeats = 0;
    watch = setInterval(() => {
      heartbeats += 1;
      if (heartbeats * heartbeatMs >= limitMs) {
        restoreRealClock();
        const error = new Error(
          `Test timed out: not done after ${heartbeats} heartbeats of its worker, ${limitMs} ms on a free machine. A test that needs longer names its own limit.`,
        );
        onTimeout(error);
        reject(error);
      }
    }, heartbeatMs);
  });
  try {
    await Promise.race([run(), hung]);
  } finally {
    clearInterval(watch);
  }
}

/**
 * A test body whose own limit counts heartbeats, for one that needs longer than
 * {@link limitTestsByHeartbeat} gives. Pass `Infinity` as the test's timeout.
 */
export function withHeartbeatLimit(
  limitMs: number,
  run: () => Promise<void>,
): () => Promise<void> {
  return () => withinHeartbeats(run, limitMs, HEARTBEAT_MS);
}

const asError = (thrown: unknown): Error =>
  thrown instanceof Error ? thrown : new Error(String(thrown));

/**
 * Makes `vi.waitFor` and `expect.poll` last as long as the test they are in.
 * Vitest gives each a second of the clock, which measures the machine again,
 * inside a test whose own limit does not. A wait still unmet when its test ends
 * stops there, and what it last failed with is the cause of the test's
 * timeout. A wait outside a test, or one that names a `timeout`, is Vitest's.
 * Answers what puts Vitest's own back.
 */
export function waitAsLongAsTheTest(
  span: () => TestSpan | undefined,
): () => void {
  const { waitFor } = vi;
  const { poll } = expect;

  vi.waitFor = (callback, options) => {
    const test = span();
    const named = typeof options === 'number' ? options : options?.timeout;
    if (test === undefined || named !== undefined) {
      return waitFor(callback, options);
    }
    test.unmet = new Error('vi.waitFor() has had no answer from its callback');
    const attempt = async (): Promise<Awaited<ReturnType<typeof callback>>> => {
      try {
        const value = await callback();
        test.unmet = undefined;
        return value;
      } catch (error) {
        test.unmet = asError(error);
        throw error;
      }
    };
    return waitFor(
      () => (test.over ? undefined : Promise.race([attempt(), test.ended])),
      { ...(options as object), timeout: NEVER_MS },
    ).then((value) =>
      // An abandoned test must not run on past its wait.
      test.over ? new Promise<never>(() => {}) : (value as never),
    );
  };

  expect.poll = ((read, options) => {
    const test = span();
    if (test === undefined || options?.timeout !== undefined) {
      return poll(read, options);
    }
    const unmet = new Error(
      'expect.poll() has had no answer from its callback',
    );
    test.unmet = unmet;
    return poll(
      async (state) => {
        try {
          const value = test.over
            ? undefined
            : await Promise.race([read(state), test.ended]);
          if (test.over) {
            return new Promise<never>(() => {});
          }
          unmet.message = `expect.poll() last read ${inspect(value)}`;
          test.unmet = unmet;
          return value as never;
        } catch (error) {
          test.unmet = asError(error);
          throw error;
        }
      },
      { ...options, timeout: NEVER_MS },
    );
  }) as typeof poll;

  return () => {
    vi.waitFor = waitFor;
    expect.poll = poll;
  };
}

function blameTheWait(timeout: unknown, { unmet }: TestSpan): void {
  if (timeout instanceof Error && unmet !== undefined) {
    timeout.message += `\nIts last wait: ${unmet.message}`;
    timeout.cause = unmet;
  }
}

/**
 * Fails a test that hangs, by the worker's own heartbeats instead of the clock.
 * On a free machine that is Vitest's own 5 s. On a starved one each heartbeat
 * comes as late as everything else the worker does, so a test that only waits
 * for its turn is not taken for a hung one: whether it passes depends on what
 * it does, never on what else the machine runs. Needs `testTimeout: 0`; a test
 * that names a limit of its own keeps that one, in wall time.
 */
export function limitTestsByHeartbeat(): void {
  let current: TestSpan | undefined;
  afterAll(waitAsLongAsTheTest(() => current));
  aroundEach(async (runTest, { task, signal }) => {
    const span = new TestSpan();
    current = span;
    signal.addEventListener('abort', () => {
      blameTheWait(signal.reason, span);
      span.end();
    });
    try {
      await (task.timeout > 0
        ? runTest()
        : withinHeartbeats(runTest, LIMIT_MS, HEARTBEAT_MS, (error) =>
            blameTheWait(error, span),
          ));
    } finally {
      span.end();
      current = undefined;
    }
  });
}
