import { createContext, useContext, useEffect, useRef, useState } from 'react';

import type { DaemonClient } from '../daemon-client';
import { useLatestCallback } from './use-latest-callback';

/** Where a screen part hears that the daemon is back; null outside the app shell. */
export const ReconnectContext = createContext<Pick<
  DaemonClient,
  'onReconnect'
> | null>(null);

/** `attempt` moves on `retry` and, while something is `missing`, each time the daemon is back. */
export function useReadAgain(missing: boolean): {
  attempt: number;
  retry: () => void;
} {
  const source = useContext(ReconnectContext);
  const [attempt, setAttempt] = useState(0);
  const retry = useLatestCallback(() => setAttempt((n) => n + 1), []);
  const back = useLatestCallback(() => {
    if (missing) {
      retry();
    }
  }, []);
  const heard = useRef(source);
  useEffect(() => {
    if (heard.current !== source) {
      heard.current = source;
      back();
    }
    return source?.onReconnect(back);
  }, [source, back]);
  return { attempt, retry };
}

export interface RetriedRead<T> {
  value: T | null;
  /** The newest read failed and there is no value to show. */
  failed: boolean;
  /** A read is out; after a failure `failed` stays true until it answers. */
  busy: boolean;
  retry: () => void;
}

interface ReadState<T> {
  id: string;
  value: T | null;
  failed: boolean;
  busy: boolean;
}

/**
 * One thing read from the daemon by `id`, read again on `retry`, on another
 * `source` and, unless `auto` is false, once the daemon is back. A null `id`
 * or `source` reads nothing and lets the value go.
 */
export function useRetriedRead<T, S>({
  id,
  source,
  read,
  known = () => null,
  auto = true,
}: {
  id: string | null;
  source: S | null;
  read: (source: S, id: string) => Promise<T>;
  /** A value already held, drawn from the first frame and not read again. */
  known?: (id: string) => T | null;
  auto?: boolean;
}): RetriedRead<T> {
  const [state, setState] = useState<ReadState<T> | null>(() => {
    const value = id === null ? null : known(id);
    return id === null || value === null
      ? null
      : { id, value, failed: false, busy: false };
  });
  const current = state?.id === id ? state : null;
  const value = current?.value ?? null;
  const off = id === null || source === null;
  const { attempt, retry } = useReadAgain(auto && !off && value === null);
  const readNow = useLatestCallback(read, []);
  const knownNow = useLatestCallback(known, []);

  useEffect(() => {
    if (id === null || source === null) {
      setState(null);
      return;
    }
    const held = knownNow(id);
    if (held !== null) {
      setState({ id, value: held, failed: false, busy: false });
      return;
    }
    let live = true;
    setState((was) =>
      was?.id === id
        ? { ...was, busy: true }
        : { id, value: null, failed: false, busy: true },
    );
    readNow(source, id).then(
      (next) => {
        if (live) {
          setState({ id, value: next, failed: false, busy: false });
        }
      },
      () => {
        if (live) {
          setState((was) => ({
            id,
            value: was?.id === id ? was.value : null,
            failed: true,
            busy: false,
          }));
        }
      },
    );
    return () => {
      live = false;
    };
  }, [id, source, attempt, readNow, knownNow]);

  return {
    value,
    failed: value === null && current?.failed === true,
    busy: current?.busy ?? !off,
    retry,
  };
}
