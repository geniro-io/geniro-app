import { taskIdOfWorktree } from '../../projects/utils/task-worktree';
import type { Run } from '../../runs/entity/run.entity';
import type { TaskRunPlace } from '../../runs/runs.types';

/**
 * Where a card's run works, as its card and its thread both say it: what was
 * recorded when it was put there. A run older than the record is known only by
 * the worktree cut for its card; null says nothing is known, as for an
 * ordinary chat and a thread a card was attached to.
 */
export function workplaceOf(
  run: Pick<Run, 'taskId' | 'cwd' | 'workplace'>,
): TaskRunPlace | null {
  if (run.taskId === null) {
    return null;
  }
  if (run.workplace !== null) {
    return run.workplace;
  }
  return run.cwd !== null && taskIdOfWorktree(run.cwd) === run.taskId
    ? 'worktree'
    : null;
}
