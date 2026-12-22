import { describe, expect, it } from 'vitest';

import { withinHeartbeats } from '../../../../vitest.test-limit';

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
