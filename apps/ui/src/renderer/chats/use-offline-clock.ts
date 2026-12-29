import { useEffect, useRef, useState } from 'react';

import { holdSecond } from '../components/use-second-tick';
import type { DaemonClient } from '../daemon-client';

/** Stands the clocks at `since`, when the open chat's machine was last heard, until it answers again. */
export function useHeldClock(since: string | null): void {
  useEffect(
    () => (since === null ? undefined : holdSecond(Date.parse(since))),
    [since],
  );
}

/**
 * Stops the clocks from the moment the connection drops until `current` says
 * the figures on screen were read after it came back. Released at the reconnect
 * itself, they would count the downtime for the moment those reads take.
 */
export function useOfflineClock(
  client: Pick<DaemonClient, 'onDisconnect'> | null,
  current: boolean,
): void {
  const release = useRef<(() => void) | null>(null);
  const [lost, setLost] = useState(false);
  useEffect(
    () =>
      client?.onDisconnect(() => {
        release.current ??= holdSecond();
        setLost(true);
      }),
    [client],
  );
  useEffect(() => {
    if (lost && current) {
      release.current?.();
      release.current = null;
      setLost(false);
    }
  }, [lost, current]);
  useEffect(
    () => () => {
      release.current?.();
      release.current = null;
    },
    [],
  );
}
