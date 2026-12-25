import { useEffect } from 'react';

import type { DaemonClient } from '../daemon-client';

const REFRESH_DELAY_MS = 250;

export type MemoryChangeClient = Pick<
  DaemonClient,
  'onMemoryChanged' | 'onReconnect'
>;

/**
 * Calls `read` once a burst of memory changes settles, and after a lost
 * connection, whose changes nobody told this window about. `read` must be stable.
 */
export function useMemoryChanges(
  client: MemoryChangeClient | null | undefined,
  read: () => void,
): void {
  useEffect(() => {
    if (!client) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
      }
      timer = setTimeout(read, REFRESH_DELAY_MS);
    };
    const offChanged = client.onMemoryChanged(schedule);
    const offConnected = client.onReconnect(schedule);
    return () => {
      offChanged();
      offConnected();
      if (timer !== null) {
        clearTimeout(timer);
      }
    };
  }, [client, read]);
}
