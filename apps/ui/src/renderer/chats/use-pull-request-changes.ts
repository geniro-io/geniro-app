import { useContext, useEffect, useRef, useState } from 'react';

import type {
  PullRequestChanges,
  PullRequestRef,
} from '../../shared/contracts';
import { pullRequestKey } from '../../shared/pull-request-ref';
import { useLatestCallback } from '../components/use-latest-callback';
import { useWhenBack } from '../components/use-retried-read';
import { FolderHostContext } from '../folder-host';
import { VISIBLE_REFRESH_TTL_MS } from './use-thread-pull-requests';

export interface PullRequestChangesReading {
  byKey: ReadonlyMap<string, PullRequestChanges>;
  reading: ReadonlySet<string>;
  failed: ReadonlyMap<string, string>;
  refresh: () => void;
}

const READS_AT_ONCE = 4;

export function usePullRequestChanges(
  refs: readonly PullRequestRef[],
): PullRequestChangesReading {
  const [byKey, setByKey] = useState<ReadonlyMap<string, PullRequestChanges>>(
    new Map(),
  );
  const [reading, setReading] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlyMap<string, string>>(new Map());
  const host = useContext(FolderHostContext);
  const issued = useRef(0);
  const readAt = useRef(0);
  const key = refs.map((ref) => ref.url).join('\n');

  const read = useLatestCallback((): void => {
    const mine = (issued.current += 1);
    const keys = new Set(refs.map(pullRequestKey));
    setByKey((was) => new Map([...was].filter(([at]) => keys.has(at))));
    setFailed(new Map());
    setReading(keys);
    if (refs.length === 0) {
      return;
    }
    const settle = (ref: PullRequestRef): void => {
      setReading((was) => {
        const next = new Set(was);
        next.delete(pullRequestKey(ref));
        return next;
      });
    };
    const readOne = async (ref: PullRequestRef): Promise<void> => {
      try {
        const [result] = await host.getPullRequestChanges([ref]);
        if (issued.current !== mine) {
          return;
        }
        if (result !== undefined) {
          setByKey((was) =>
            new Map(was).set(pullRequestKey(result.ref), result),
          );
        }
      } catch (err) {
        if (issued.current === mine) {
          setFailed((was) =>
            new Map(was).set(pullRequestKey(ref), String(err)),
          );
        }
      } finally {
        if (issued.current === mine) {
          settle(ref);
        }
      }
    };
    const queue = [...refs];
    const worker = async (): Promise<void> => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        await readOne(next);
      }
      if (issued.current === mine && queue.length === 0) {
        readAt.current = Date.now();
      }
    };
    for (let at = 0; at < Math.min(READS_AT_ONCE, refs.length); at += 1) {
      void worker();
    }
  }, [key, host]);

  useEffect(() => {
    read();
  }, [read]);
  useWhenBack(() => failed.size > 0 || reading.size > 0, read);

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

  return { byKey, reading, failed, refresh: read };
}
