import {
  createContext,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { DaemonClient } from '../daemon-client';
import { SilentMachineContext } from './stored-on';
import { useLatestCallback } from './use-latest-callback';

/** Where a screen part hears that the daemon is back; null outside the app shell. */
export const ReconnectContext = createContext<Pick<
  DaemonClient,
  'onReconnect'
> | null>(null);

/** Calls `again` each time the daemon, or the machine that holds the thing, is back while something is `missing`, asked at that moment. */
export function useWhenBack(missing: () => boolean, again: () => void): void {
  const source = useContext(ReconnectContext);
  const back = useLatestCallback(() => {
    if (missing()) {
      again();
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
  const silent = useContext(SilentMachineContext);
  const wasSilent = useRef(silent);
  useEffect(() => {
    if (wasSilent.current !== null && silent === null) {
      back();
    }
    wasSilent.current = silent;
  }, [silent, back]);
}

/**
 * `attempt` moves on `retry` and, while something is `missing`, each time the
 * daemon is back; `unasked` says the newest one was the daemon's return.
 */
export function useReadAgain(missing: boolean | (() => boolean)): {
  attempt: number;
  unasked: boolean;
  retry: () => void;
} {
  const [{ attempt, unasked }, setAttempt] = useState({
    attempt: 0,
    unasked: false,
  });
  const again = (byReturn: boolean): void =>
    setAttempt((was) => ({ attempt: was.attempt + 1, unasked: byReturn }));
  const retry = useLatestCallback(() => again(false), []);
  useWhenBack(typeof missing === 'function' ? missing : () => missing, () =>
    again(true),
  );
  return { attempt, unasked, retry };
}

/**
 * {@link useReadAgain} for a hook that reads in an effect of its own: the
 * effect depends on `attempt` and holds `unread` true from the moment it asks
 * until an answer lands, so a read lost with the connection is asked again.
 */
export function useUnread(): {
  unread: RefObject<boolean>;
  attempt: number;
  retry: () => void;
} {
  const unread = useRef(false);
  const { attempt, retry } = useReadAgain(() => unread.current);
  return { unread, attempt, retry };
}

export interface RetriedRead<T> {
  value: T | null;
  /** The newest read failed and there is no value to show. */
  failed: boolean;
  /** A read is out; after a failure `failed` stays true until it answers. */
  busy: boolean;
  /** The newest read was the daemon's return, not a press. */
  unasked: boolean;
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
 * `source` and once the daemon is back. A null `id` or `source` reads nothing
 * and lets the value go.
 */
export function useRetriedRead<T, S>({
  id,
  source,
  read,
  known = () => null,
}: {
  id: string | null;
  source: S | null;
  read: (source: S, id: string) => Promise<T>;
  /** A value already held, drawn from the first frame and not read again. */
  known?: (id: string) => T | null;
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
  const { attempt, unasked, retry } = useReadAgain(!off && value === null);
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
    unasked,
    retry,
  };
}
