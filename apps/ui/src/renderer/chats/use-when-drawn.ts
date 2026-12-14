import { type RefObject, useLayoutEffect, useRef } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';

interface Waiter {
  runId: string;
  resolve: () => void;
}

/**
 * Answers once the open thread draws its rows, or at once for a thread that is
 * not the one on screen: whatever holds a message until it can be seen in the
 * thread waits here.
 */
export function useWhenDrawn(
  drawnRunId: string | null,
  activeRunId: string | null,
  activeRunIdRef: RefObject<string | null>,
): (runId: string) => Promise<void> {
  const waitersRef = useRef<Waiter[]>([]);
  const settled = (runId: string): boolean =>
    runId === drawnRunId || runId !== activeRunIdRef.current;
  useLayoutEffect(() => {
    const waiting = waitersRef.current;
    waitersRef.current = waiting.filter(({ runId }) => !settled(runId));
    for (const waiter of waiting) {
      if (settled(waiter.runId)) {
        waiter.resolve();
      }
    }
  }, [drawnRunId, activeRunId]);
  useLayoutEffect(
    () => () => {
      for (const { resolve } of waitersRef.current.splice(0)) {
        resolve();
      }
    },
    [],
  );
  return useLatestCallback(
    (runId: string): Promise<void> =>
      settled(runId)
        ? Promise.resolve()
        : new Promise((resolve) => {
            waitersRef.current.push({ runId, resolve });
          }),
    [],
  );
}
