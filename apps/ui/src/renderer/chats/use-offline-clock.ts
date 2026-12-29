import { useEffect, useRef, useState } from 'react';

import { holdSecond } from '../components/use-second-tick';
import type { DaemonClient } from '../daemon-client';

/** Stops the clocks while nothing confirms that what they count goes on: the open chat's machine is silent. */
export function useHeldClock(held: boolean): void {
  useEffect(() => (held ? holdSecond() : undefined), [held]);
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
