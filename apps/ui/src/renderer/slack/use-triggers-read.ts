import { useEffect, useRef, useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';

export interface TriggersRead<T> {
  /** Null until the first answer. */
  data: T | null;
  error: string | null;
  reload: () => void;
}

/** One read of the daemon about Slack or its triggers, read again on each `triggers_changed`, after a reconnect and from a daemon started anew. */
export function useTriggersRead<T>(
  read: (() => Promise<T>) | null,
  client: DaemonClient | null,
): TriggersRead<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const ready = read !== null;

  const reload = useLatestCallback((): void => {
    if (read === null) {
      return;
    }
    const mine = ++generation.current;
    void read()
      .then((answer) => {
        if (mine === generation.current) {
          setData(answer);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (mine === generation.current) {
          setError(describeDaemonError(err));
        }
      });
  }, []);

  useEffect(() => {
    if (ready) {
      reload();
    }
  }, [ready, client, reload]);
  useEffect(() => client?.onTriggersChanged(reload), [client, reload]);
  useEffect(() => client?.onReconnect(reload), [client, reload]);

  return { data, error, reload };
}
