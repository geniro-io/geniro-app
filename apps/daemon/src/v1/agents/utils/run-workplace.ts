import { taskIdOfWorktree } from '../../projects/utils/task-worktree';
import type { Run } from '../../runs/entity/run.entity';
import type { TaskRunPlace } from '../../runs/runs.types';
import type { CheckoutState } from './repository-root';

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

/** What a run records when it works in its folder's own checkout, not a worktree cut for its card. */
export function checkoutPlaceOf({
  repository,
}: Pick<CheckoutState, 'repository'>): TaskRunPlace {
  return repository ? 'checkout' : 'folder';
}
