import { useEffect, useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';

export interface RunDaemonRead<T> {
  /** Which run the value was read from — see the guard below. */
  runId: string | null;
  value: T;
  /**
   * Whether a read of this run has answered (a failed one included) — what
   * tells the value a thread opened with from one arriving while it is open.
   */
  loaded: boolean;
  /** Why the newest read failed; `value` is then the last one that did not. */
  error: string | null;
  /** Reads the list again. */
  retry: () => void;
}

type ReadState<T> = Omit<RunDaemonRead<T>, 'retry'>;

/**
 * One whole-run list the open thread's panel draws, read from the DAEMON
 * rather than folded from the transcript: a thread opens on its newest page,
 * so a local fold would silently drop what was written earlier. Re-read when
 * `trigger` moves — the newest seq of the rows the list is made of, which is
 * monotonic within a thread and does not move when older history pages in —
 * and, given `client`, after a reconnect.
 *
 * `read` and `empty` must keep their identity across renders (module-level
 * constants), since the read is keyed on them.
 */
export function useRunDaemonRead<Api, T>(
  api: Api | null,
  runId: string | null,
  trigger: number | string,
  read: (api: Api, runId: string) => Promise<T>,
  empty: T,
  client: Pick<DaemonClient, 'onReconnect'> | null = null,
): RunDaemonRead<T> {
  const [state, setState] = useState<ReadState<T>>(() => ({
    runId,
    value: empty,
    loaded: false,
    error: null,
  }));
  const [again, setAgain] = useState(0);
  const retry = useLatestCallback(() => setAgain((n) => n + 1), []);
  useEffect(() => client?.onReconnect(retry), [client, retry]);

  useEffect(() => {
    if (api === null || runId === null) {
      setState({ runId, value: empty, loaded: false, error: null });
      return;
    }
    let cancelled = false;
    read(api, runId)
      .then((value) => {
        if (!cancelled) {
          setState({ runId, value, loaded: true, error: null });
        }
      })
      // The last answer stays: a list that could not be read again has not
      // become empty.
      .catch((err: unknown) => {
        if (!cancelled) {
          setState((was) => ({
            runId,
            value: was.runId === runId ? was.value : empty,
            loaded: true,
            error: describeDaemonError(err),
          }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, runId, trigger, read, empty, again]);

  // A thread switch renders once before the effect replaces the value, so
  // without this the new thread would show the previous run's list.
  return state.runId === runId
    ? { ...state, retry }
    : { runId, value: empty, loaded: false, error: null, retry };
}

/** A list the thread's panel could not read, and how to read it again. */
export interface FailedRead {
  label: string;
  error: string;
  retry: () => void;
}

export function failedRead(
  label: string,
  { error, retry }: Pick<RunDaemonRead<unknown>, 'error' | 'retry'>,
): FailedRead[] {
  return error === null ? [] : [{ label, error, retry }];
}
