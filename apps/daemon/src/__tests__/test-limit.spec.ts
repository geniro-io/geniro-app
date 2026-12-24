import { describe, expect, it, vi } from 'vitest';

import {
  TestSpan,
  waitAsLongAsTheTest,
  withHeartbeatLimit,
  withinHeartbeats,
} from '../../../../vitest.test-limit';
import { frozenClock } from './frozen-clock';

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

  it('fails a body with a limit of its own that never settles', async () => {
    await expect(
      withHeartbeatLimit(LIMIT_MS, () => new Promise<void>(() => {}))(),
    ).rejects.toThrow('Test timed out');
  });

  it.each([
    ['faked timers', () => void vi.useFakeTimers()],
    ['a frozen clock', () => void frozenClock([])],
  ])(
    'puts the real clock back under a body it gives up on with %s',
    async (_kind, fake) => {
      const real = [globalThis.setTimeout, globalThis.clearTimeout, Date.now];

      await expect(
        withHeartbeatLimit(LIMIT_MS, () => {
          fake();
          return new Promise<void>(() => {});
        })(),
      ).rejects.toThrow('Test timed out');

      expect([
        globalThis.setTimeout,
        globalThis.clearTimeout,
        Date.now,
      ]).toEqual(real);
    },
  );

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

  const { waitFor } = vi;

  /** A wait of a test of its own, which `end` ends. */
  function waitIn(begin: () => PromiseLike<unknown>) {
    const span = new TestSpan();
    const ranOn = vi.fn();
    const restore = waitAsLongAsTheTest(() => span);
    try {
      void begin().then(ranOn);
    } finally {
      restore();
    }
    return { span, ranOn };
  }

  describe.each([
    {
      kind: 'vi.waitFor',
      start: (read: () => unknown) =>
        vi.waitFor(() => expect(read()).toBe('succeeded')),
      unmet: "expected 'running' to be 'succeeded'",
      startSilent: (read: () => unknown) => vi.waitFor(read),
    },
    {
      kind: 'expect.poll',
      start: (read: () => unknown) => expect.poll(read).toBe('succeeded'),
      unmet: "expect.poll() last read 'running'",
      startSilent: (read: () => unknown) => expect.poll(read).toBe('succeeded'),
    },
  ])(
    '$kind, once its test has ended',
    ({ kind, start, unmet, startSilent }) => {
      it('reads nothing more, does not run on, and leaves what it last saw', async () => {
        const read = vi.fn(() => 'running');
        const { span, ranOn } = waitIn(() => start(read));
        await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(1));

        span.end();
        const reads = read.mock.calls.length;
        await turn(200);

        expect(read).toHaveBeenCalledTimes(reads);
        expect(ranOn).not.toHaveBeenCalled();
        expect(span.unmet?.message).toContain(unmet);
      });

      it('is named when its callback never answered', async () => {
        const read = vi.fn(() => new Promise(() => {}));
        const { span } = waitIn(() => startSilent(read));
        await waitFor(() => expect(read).toHaveBeenCalled());

        span.end();

        expect(span.unmet?.message).toBe(
          `${kind}() has had no answer from its callback`,
        );
        expect(span.unmet?.stack).toContain('test-limit.spec.ts');
      });
    },
  );

  it('names what an expect.poll callback threw', async () => {
    const read = vi.fn(() => {
      throw new Error('no such row');
    });
    const { span } = waitIn(() => expect.poll(read).toBe('succeeded'));
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(1));

    span.end();

    expect(span.unmet?.message).toBe('no such row');
  });
});
