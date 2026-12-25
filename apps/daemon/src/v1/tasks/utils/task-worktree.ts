import { join } from 'node:path';

import { ownDataDirPath } from '../../agents/utils/own-data-dir';

/**
 * TWIN: `WORKTREES_DIR_NAME` and `worktreesRoot` in
 * `apps/ui/src/main/worktree-service.ts`, which makes every card's worktree at
 * `<userData>/worktrees/<taskId>`. Change one and change the other.
 */
export const TASK_WORKTREES_DIR_NAME = 'worktrees';

export function taskWorktreesRoot(): string {
  return ownDataDirPath(TASK_WORKTREES_DIR_NAME);
}

/**
 * Where a scheduled run works when its project is a git repository: the
 * worktree main cut for that one fire.
 *
 * TWIN: `fireWorktreePath` in `apps/ui/src/main/worktree-service.ts`.
 */
export function scheduleFireFolder(
  worktreesRoot: string,
  fireId: string,
): string {
  return join(worktreesRoot, `sched-${fireId}`);
}

/** The worktree main cut for a card's run. */
export function taskRunFolder(taskId: string, worktreesRoot: string): string {
  return join(worktreesRoot, taskId);
}
