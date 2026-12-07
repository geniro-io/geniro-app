import { useEffect, useRef } from 'react';

import { useLatestCallback } from './use-latest-callback';

/**
 * A read that never runs twice at once. A call while one runs only marks it
 * stale, and one more read follows when it ends, however many calls came in
 * between. Reads run one after another, so an older answer never lands after
 * a newer one. `live()` is false once the component is gone; `run` handles
 * its own errors.
 */
export function useCoalescedRead(
  run: (live: () => boolean) => Promise<void>,
): () => void {
  const state = useRef({ running: false, stale: false, mounted: true });

  useEffect(() => {
    const held = state.current;
    held.mounted = true;
    return () => {
      held.mounted = false;
    };
  }, []);

  const latest = useRef(run);
  latest.current = run;

  return useLatestCallback((): void => {
    const held = state.current;
    if (held.running) {
      held.stale = true;
      return;
    }
    held.running = true;
    const live = (): boolean => held.mounted;
    void (async () => {
      try {
        do {
          held.stale = false;
          await latest.current(live);
        } while (held.stale && held.mounted);
      } finally {
        held.running = false;
      }
    })();
  }, []);
}
