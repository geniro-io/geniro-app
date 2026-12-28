// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { afterPopstate } from './after-popstate';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('afterPopstate', () => {
  beforeEach(() => {
    window.history.pushState({ entry: 1 }, '');
  });

  describe('under fake timers', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('fails by name at once when go raises no popstate', async () => {
      const started = performance.now();
      await expect(
        afterPopstate(() => undefined, 'closing the sheet'),
      ).rejects.toThrow('closing the sheet raised no popstate');
      expect(performance.now() - started).toBeLessThan(1000);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('under real timers', () => {
    it('resolves once the traversal delivers its popstate', async () => {
      await expect(
        afterPopstate(() => window.history.back()),
      ).resolves.toBeUndefined();
    });

    it('waits for a traversal that the worker was too busy to run for longer than the limit', async () => {
      await expect(
        afterPopstate(() => {
          window.history.back();
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2100);
        }),
      ).resolves.toBeUndefined();
    });

    it('fails by name when go raises no popstate', async () => {
      await expect(
        afterPopstate(() => undefined, 'closing the sheet'),
      ).rejects.toThrow('closing the sheet raised no popstate');
    });
  });
});
