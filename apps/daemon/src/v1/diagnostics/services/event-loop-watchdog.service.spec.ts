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

describe('EventLoopWatchdogService', () => {
  const watchdog = new EventLoopWatchdogService();

  afterEach(() => {
    watchdog.onModuleDestroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('warns with how long the loop could not turn, even when its check is the first thing to run after the block', () => {
    // Only the service's timer is faked, so no check runs but the one below;
    // the block itself is real time.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const warn = spyOnLogger(EventLoopWatchdogService.name);
    watchdog.onModuleInit();

    blockFor(EVENT_LOOP_BLOCK_WARN_MS + 400);
    watchdog.check();

    expect(warn).toHaveBeenCalledTimes(1);
    const [line] = warn.mock.calls[0]!;
    const blocked = Number(/blocked for (\d+) ms/.exec(String(line))?.[1]);
    expect(blocked).toBeGreaterThanOrEqual(EVENT_LOOP_BLOCK_WARN_MS);
  });

  it('stays quiet while the loop keeps turning', () => {
    vi.useFakeTimers({
      toFake: ['setInterval', 'clearInterval', 'performance'],
    });
    const warn = spyOnLogger(EventLoopWatchdogService.name);
    const check = vi.spyOn(watchdog, 'check');
    watchdog.onModuleInit();

    vi.advanceTimersByTime(EVENT_LOOP_BLOCK_WARN_MS * 3);

    expect(check.mock.calls.length).toBeGreaterThan(1);
    expect(warn).not.toHaveBeenCalled();
  });
});
