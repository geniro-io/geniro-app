import { useEffect, useRef } from 'react';

import { useLatestCallback } from './use-latest-callback';

/**
 * One-shot timers that end with the component: every one still pending when it
 * unmounts is cleared, so nothing fires into a screen that is gone. The
 * returned function is stable.
 */
export function useTimeouts(): (callback: () => void, ms: number) => void {
  const pending = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = pending.current;
    return () => {
      for (const timer of timers) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);
  return useLatestCallback((callback: () => void, ms: number): void => {
    const timer = setTimeout(() => {
      pending.current.delete(timer);
      callback();
    }, ms);
    pending.current.add(timer);
  }, []);
}
