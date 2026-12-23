import { useEffect, useState } from 'react';

import type { DaemonApis } from '../daemon-api';

/**
 * Whether a git worktree can be cut from the folder a card's runs start in.
 * True until the daemon says otherwise, and while it cannot say.
 */
export function useCutsWorktrees(
  tasksApi: Pick<DaemonApis['tasks'], 'readTaskWorkplace'> | null,
  taskId: string,
  folder: string | null,
): boolean {
  const [without, setWithout] = useState<string | null>(null);
  const key = `${taskId}\n${folder ?? ''}`;
  useEffect(() => {
    if (tasksApi === null) {
      return undefined;
    }
    let live = true;
    void tasksApi
      .readTaskWorkplace({ taskId })
      .then(({ cutsWorktrees }) => cutsWorktrees)
      .catch(() => true)
      .then((cuts) => {
        if (live) {
          setWithout(cuts ? null : key);
        }
      });
    return () => {
      live = false;
    };
  }, [tasksApi, taskId, key]);
  return without !== key;
}
