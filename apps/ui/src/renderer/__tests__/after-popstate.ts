import { act } from 'react';
import { vi } from 'vitest';

import {
  HEARTBEAT_MS,
  withinHeartbeats,
} from '../../../../../vitest.test-limit';

/**
 * Run `go` and wait for the `popstate` it raises. jsdom delivers a history
 * traversal on a later task, so a press that pops history is only finished
 * once that event has run — and a `go` that raises none (a page that closed
 * itself instead of going back through history) fails here, by name.
 */
export async function afterPopstate(
  go: () => void,
  what = 'the action',
): Promise<void> {
  await act(async () => {
    let fired = false;
    let onPop: () => void = () => undefined;
    const noPopstate = () => new Error(`${what} raised no popstate`);
    const popped = new Promise<void>((resolve) => {
      onPop = () => {
        fired = true;
        resolve();
      };
      window.addEventListener('popstate', onPop, { once: true });
    });
    const disarm = () => window.removeEventListener('popstate', onPop);
    try {
      go();
    } catch (err) {
      disarm();
      throw err;
    }
    // jsdom's traversal timer, set during a tick, fires only at 1ms, and no
    // fake clock moves by itself, so a missing popstate fails right here.
    if (vi.isFakeTimers()) {
      await vi.advanceTimersByTimeAsync(1);
      if (!fired) {
        disarm();
        throw noPopstate();
      }
    }
    try {
      await withinHeartbeats(() => popped, 2000, HEARTBEAT_MS);
    } catch {
      disarm();
      throw noPopstate();
    }
  });
}
