import { useEffect, useState } from 'react';

import type { DaemonClient } from '../daemon-client';

/**
 * The newest `spendUpdatedAt` the daemon announced for this run, 0 before
 * one: a trigger to read its figures again, never a figure. A polled bill lands
 * on its row up to a minute after the turn settles, so no settled turn follows
 * it.
 *
 * It only moves forward, since announces are not ordered against each other,
 * and is stamped with its run: a mark left by a busy thread would otherwise
 * swallow the next thread's older announce.
 */
export function useSpendMark(
  client: Pick<DaemonClient, 'onRunStatus'> | null,
  runId: string | null,
): number {
  const [mark, setMark] = useState<{ runId: string | null; at: number }>(
    () => ({ runId, at: 0 }),
  );
  useEffect(() => {
    if (client === null || runId === null) {
      return;
    }
    return client.onRunStatus((event) => {
      const at = event.spendUpdatedAt;
      if (event.runId !== runId || at === undefined) {
        return;
      }
      setMark((known) =>
        known.runId !== runId || at > known.at ? { runId, at } : known,
      );
    });
  }, [client, runId]);
  return mark.runId === runId ? mark.at : 0;
}
