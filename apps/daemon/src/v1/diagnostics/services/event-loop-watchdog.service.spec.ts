import { afterEach, describe, expect, it, vi } from 'vitest';

import { spyOnLogger } from '../../../__tests__/spy-on-logger';
import {
  EVENT_LOOP_BLOCK_WARN_MS,
  EventLoopWatchdogService,
} from './event-loop-watchdog.service';

function blockFor(ms: number): void {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    // Holds the event loop the way a chain of synchronous queries does.
  }
}

function turn(ms = 60): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

describe('EventLoopWatchdogService', () => {
  const watchdog = new EventLoopWatchdogService();

  afterEach(() => {
    watchdog.onModuleDestroy();
    vi.restoreAllMocks();
  });

  it('warns with how long the loop could not turn, even when its check is the first thing to run after the block', async () => {
    const warn = spyOnLogger(EventLoopWatchdogService.name);
    watchdog.onModuleInit();
    await turn();

    blockFor(EVENT_LOOP_BLOCK_WARN_MS + 400);
    watchdog.check();

    expect(warn).toHaveBeenCalledTimes(1);
    const [line] = warn.mock.calls[0]!;
    const blocked = Number(/blocked for (\d+) ms/.exec(String(line))?.[1]);
    expect(blocked).toBeGreaterThanOrEqual(EVENT_LOOP_BLOCK_WARN_MS);
  });

  it('stays quiet while the loop keeps turning', async () => {
    const warn = spyOnLogger(EventLoopWatchdogService.name);
    watchdog.onModuleInit();
    await turn(200);

    watchdog.check();

    expect(warn).not.toHaveBeenCalled();
  });
});
