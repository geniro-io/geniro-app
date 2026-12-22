import { aroundEach } from 'vitest';

const HEARTBEAT_MS = 50;
const LIMIT_MS = 5_000;

// Taken before a spec can fake them.
const { setInterval, clearInterval } = globalThis;

/** Rejects once `run` is still not done after `limitMs` worth of this process's own heartbeats. */
export async function withinHeartbeats(
  run: () => Promise<void>,
  limitMs: number,
  heartbeatMs: number,
): Promise<void> {
  let watch: ReturnType<typeof setInterval> | undefined;
  const hung = new Promise<never>((_resolve, reject) => {
    let heartbeats = 0;
    watch = setInterval(() => {
      heartbeats += 1;
      if (heartbeats * heartbeatMs >= limitMs) {
        reject(
          new Error(
            `Test timed out: not done after ${heartbeats} heartbeats of its worker, ${limitMs} ms on a free machine. A test that needs longer names its own limit.`,
          ),
        );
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
 * Fails a test that hangs, by the worker's own heartbeats instead of the clock.
 * On a free machine that is Vitest's own 5 s. On a starved one each heartbeat
 * comes as late as everything else the worker does, so a test that only waits
 * for its turn is not taken for a hung one: whether it passes depends on what
 * it does, never on what else the machine runs. Needs `testTimeout: 0`; a test
 * that names a limit of its own keeps that one, in wall time.
 */
export function limitTestsByHeartbeat(): void {
  aroundEach(async (runTest, { task }) => {
    await (task.timeout > 0
      ? runTest()
      : withinHeartbeats(runTest, LIMIT_MS, HEARTBEAT_MS));
  });
}
