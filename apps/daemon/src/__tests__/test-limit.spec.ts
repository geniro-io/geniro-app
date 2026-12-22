import { describe, expect, it, vi } from 'vitest';

import {
  TestSpan,
  waitAsLongAsTheTest,
  withinHeartbeats,
} from '../../../../vitest.test-limit';

const LIMIT_MS = 200;
const HEARTBEAT_MS = 10;

const turn = (ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

function holdTheThread(ms: number): void {
  const until = performance.now() + ms;
  while (performance.now() < until) {
    // Busy on purpose.
  }
}

describe('the time limit of a test', () => {
  it('fails a test that never settles, so a hang cannot hold the suite', async () => {
    await expect(
      withinHeartbeats(
        () => new Promise<void>(() => {}),
        LIMIT_MS,
        HEARTBEAT_MS,
      ),
    ).rejects.toThrow('Test timed out');
  });

  it('passes a test the machine kept from running for several times the limit', async () => {
    const started = performance.now();

    await withinHeartbeats(
      async () => {
        for (let step = 0; step < 10; step += 1) {
          await turn(1);
          holdTheThread(60);
        }
      },
      LIMIT_MS,
      HEARTBEAT_MS,
    );

    expect(performance.now() - started).toBeGreaterThan(LIMIT_MS * 2);
  });

  it('hands on what the test itself failed with', async () => {
    await expect(
      withinHeartbeats(
        () => Promise.reject(new Error('its own failure')),
        LIMIT_MS,
        HEARTBEAT_MS,
      ),
    ).rejects.toThrow('its own failure');
  });
});

/** Past the second Vitest would give a wait of its own. */
const LATE_MS = 1_300;

describe('a wait inside a test', () => {
  const lateAnswer = (): (() => string) => {
    let answer = 'running';
    setTimeout(() => {
      answer = 'succeeded';
    }, LATE_MS);
    return () => answer;
  };

  it('outlasts a second: vi.waitFor', async () => {
    const read = lateAnswer();

    await vi.waitFor(() => expect(read()).toBe('succeeded'));
  });

  it('outlasts a second: expect.poll', async () => {
    await expect.poll(lateAnswer()).toBe('succeeded');
  });

  it('keeps the limit it names', async () => {
    await expect(
      vi.waitFor(() => expect('running').toBe('succeeded'), { timeout: 20 }),
    ).rejects.toThrow("expected 'running' to be 'succeeded'");
  });

  it('stops when its test ends, and leaves what it was waiting for', async () => {
    const { waitFor } = vi;
    const ended = new TestSpan();
    const read = vi.fn(() => 'running');
    const ranOn = vi.fn();
    const restore = waitAsLongAsTheTest(() => ended);
    try {
      void vi.waitFor(() => expect(read()).toBe('succeeded')).then(ranOn);
      await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(1));
      expect(ended.unmet?.message).toBe(
        "expected 'running' to be 'succeeded' // Object.is equality",
      );
    } finally {
      restore();
    }

    ended.end();
    await turn(60);
    const reads = read.mock.calls.length;
    await turn(150);

    expect(read).toHaveBeenCalledTimes(reads);
    expect(ranOn).not.toHaveBeenCalled();
  });
});
