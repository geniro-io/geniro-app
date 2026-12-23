import { useMemo, useRef, useState } from 'react';

import type { BoardWait } from '../command-center/board-attention';
import { useLatestCallback } from '../components/use-latest-callback';

/** What one reply does to the request its thread showed when it was sent. */
export interface ReplyMark {
  hide: () => void;
  restore: () => void;
}

/** A reply to `runId` is being sent under `clientMessageId`. */
export type ReplyTo = (runId: string, clientMessageId: string) => ReplyMark;

type Waits = ReadonlyMap<string, BoardWait> | null | undefined;

interface Answered {
  finishKey: string;
  clientMessageId: string;
}

/**
 * The board's waits less each request a reply of this device answers, until
 * the reply is refused. A newer request has another `finishKey`, so it shows.
 */
export function useAnsweredRequests(boardWaits: Waits): {
  openWaits: Waits;
  replyTo: ReplyTo;
} {
  const [answered, setAnswered] = useState<ReadonlyMap<string, Answered>>(
    () => new Map(),
  );
  const openWaits = useMemo(
    () =>
      !boardWaits || answered.size === 0
        ? boardWaits
        : new Map(
            [...boardWaits].filter(
              ([runId, wait]) =>
                wait.kind !== 'decision' ||
                answered.get(runId)?.finishKey !== wait.finishKey,
            ),
          ),
    [boardWaits, answered],
  );
  const firstAnswered = useRef(new Map<string, string | null>());
  const replyTo = useLatestCallback<ReplyTo>((runId, clientMessageId) => {
    // A Retry or re-press answers what its first attempt answered.
    let finishKey = firstAnswered.current.get(clientMessageId);
    if (finishKey === undefined) {
      const wait = openWaits?.get(runId);
      finishKey = wait?.kind === 'decision' ? wait.finishKey : null;
      firstAnswered.current.set(clientMessageId, finishKey);
    }
    return {
      hide: () => {
        if (finishKey !== null) {
          setAnswered((held) =>
            new Map(held).set(runId, { finishKey, clientMessageId }),
          );
        }
      },
      restore: () =>
        setAnswered((held) => {
          if (held.get(runId)?.clientMessageId !== clientMessageId) {
            return held;
          }
          const next = new Map(held);
          next.delete(runId);
          return next;
        }),
    };
  }, []);
  return { openWaits, replyTo };
}
