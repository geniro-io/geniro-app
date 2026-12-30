import { useRef, useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';

/** The queues whose next message was due while its editor was open: `now` is read at once, `shown` is drawn. */
export function useHeldQueues() {
  const [shown, show] = useState<ReadonlySet<string>>(() => new Set());
  const now = useRef(shown);
  /** Whether that changed anything. */
  const hold = useLatestCallback((key: string, holds: boolean): boolean => {
    if (now.current.has(key) === holds) {
      return false;
    }
    const next = new Set(now.current);
    if (holds) {
      next.add(key);
    } else {
      next.delete(key);
    }
    now.current = next;
    show(next);
    return true;
  }, []);
  return { now, shown, hold };
}
