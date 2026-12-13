import { useEffect, useRef, useState } from 'react';

import type {
  PullRequestChanges,
  PullRequestRef,
} from '../../shared/contracts';
import { pullRequestKey } from '../../shared/pull-request-ref';
import { useLatestCallback } from '../components/use-latest-callback';
import { VISIBLE_REFRESH_TTL_MS } from './use-thread-pull-requests';

export interface PullRequestChangesReading {
  byKey: ReadonlyMap<string, PullRequestChanges>;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function usePullRequestChanges(
  refs: readonly PullRequestRef[],
): PullRequestChangesReading {
  const [byKey, setByKey] = useState<ReadonlyMap<string, PullRequestChanges>>(
    new Map(),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const issued = useRef(0);
  const readAt = useRef(0);
  const key = refs.map((ref) => ref.url).join('\n');

  const read = useLatestCallback((): void => {
    if (refs.length === 0) {
      return;
    }
    const mine = (issued.current += 1);
    setLoading(true);
    setError(null);
    void window.geniro
      .getPullRequestChanges(refs)
      .then((results) => {
        if (issued.current !== mine) {
          return;
        }
        readAt.current = Date.now();
        setByKey(
          new Map(
            results.map((result) => [pullRequestKey(result.ref), result]),
          ),
        );
      })
      .catch((err: unknown) => {
        if (issued.current === mine) {
          setError(String(err));
        }
      })
      .finally(() => {
        if (issued.current === mine) {
          setLoading(false);
        }
      });
  }, [key]);

  useEffect(() => {
    read();
  }, [read]);

  useEffect(() => {
    const onReturn = (): void => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - readAt.current >= VISIBLE_REFRESH_TTL_MS
      ) {
        read();
      }
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [read]);

  return { byKey, loading, error, refresh: read };
}
