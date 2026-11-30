import { useEffect, useState } from 'react';

import { readRunById } from '../chats/read-run';
import type { DaemonApis } from '../daemon-api';

/**
 * The title of the thread an agent's write came from, read by its run id; null
 * while unread, for a run that is gone or has no title.
 */
export function useProposalThread(
  apis: DaemonApis | null,
  runId: string | null,
): string | null {
  const [read, setRead] = useState<{
    runId: string;
    title: string | null;
  } | null>(null);

  useEffect(() => {
    if (apis === null || runId === null) {
      return;
    }
    let live = true;
    void readRunById(apis.chats, apis.teams, runId, { includeSystem: true })
      .then((run) => run?.title ?? null)
      .catch(() => null)
      .then((title) => {
        if (live) {
          setRead({ runId, title });
        }
      });
    return () => {
      live = false;
    };
  }, [apis, runId]);

  return read !== null && read.runId === runId ? read.title : null;
}
