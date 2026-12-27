import { useEffect, useState } from 'react';

import type { DaemonClient } from '../daemon-client';

/** Whether the daemon is out of reach since the socket dropped. */
export function useDisconnected(
  client: Pick<DaemonClient, 'onDisconnect' | 'onReconnect'> | null,
): boolean {
  const [lost, setLost] = useState(false);
  useEffect(() => {
    setLost(false);
    if (client === null) {
      return;
    }
    const offLost = client.onDisconnect(() => setLost(true));
    const offBack = client.onReconnect(() => setLost(false));
    return () => {
      offLost();
      offBack();
    };
  }, [client]);
  return lost;
}
