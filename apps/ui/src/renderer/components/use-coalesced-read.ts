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

/**
 * {@link useCoalescedRead} whose caller can wait: `refresh` settles once a read
 * begun after the call has ended, and says whether that read landed. `run`
 * answers the same.
 */
export function useAwaitedRead(
  run: (live: () => boolean) => Promise<boolean>,
): { read: () => void; refresh: () => Promise<boolean> } {
  const waiting = useRef<((landed: boolean) => void)[]>([]);
  const read = useCoalescedRead(async (live) => {
    const asked = waiting.current;
    waiting.current = [];
    const landed = await run(live);
    for (const settle of asked) {
      settle(landed);
    }
  });
  const refresh = useLatestCallback(
    (): Promise<boolean> =>
      new Promise((resolve) => {
        waiting.current.push(resolve);
        read();
      }),
    [read],
  );
  return { read, refresh };
}
