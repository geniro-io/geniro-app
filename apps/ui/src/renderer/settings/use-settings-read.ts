import { useEffect, useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';

export interface SettingsRead<T> {
  data: T | null;
  error: string | null;
  reload: () => void;
}

/**
 * One read of a settings page: asked when `read` changes, on `reload`, and
 * when the connection of `client` comes back. The last answer stays while
 * the next one is asked for; a null `read` asks nothing. `read` must keep its
 * identity across renders.
 */
export function useSettingsRead<T>(
  read: (() => Promise<T>) | null,
  client: Pick<DaemonClient, 'onReconnect'> | null,
): SettingsRead<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    if (read === null) {
      return undefined;
    }
    let live = true;
    read()
      .then((answer) => {
        if (live) {
          setData(answer);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (live) {
          setError(describeDaemonError(err));
        }
      });
    return () => {
      live = false;
    };
  }, [read, generation]);

  const reload = useLatestCallback((): void => {
    setError(null);
    setGeneration((held) => held + 1);
  }, []);

  useEffect(() => {
    if (client === null) {
      return undefined;
    }
    return client.onReconnect(() => reload());
  }, [client, reload]);

  return { data, error, reload };
}
