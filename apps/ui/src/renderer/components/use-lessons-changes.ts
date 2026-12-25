import { useEffect } from 'react';

import type { DaemonClient } from '../daemon-client';

export type LessonsChangeClient = Pick<
  DaemonClient,
  'onLessonsChanged' | 'onReconnect'
>;

/** Calls `read` on every lessons change, and after a lost connection. `read` must be stable. */
export function useLessonsChanges(
  client: LessonsChangeClient | null,
  read: () => void,
): void {
  useEffect(() => {
    if (client === null) {
      return;
    }
    const offChanged = client.onLessonsChanged(() => read());
    const offConnected = client.onReconnect(() => read());
    return () => {
      offChanged();
      offConnected();
    };
  }, [client, read]);
}
