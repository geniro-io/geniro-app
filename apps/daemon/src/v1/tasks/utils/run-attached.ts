import type { Task } from '../entity/task.entity';

/**
 * Whether a card's run is a thread `attach_task` linked to it, and that
 * thread is still there to continue: the one answer the card wire, the queue
 * and a Run press all read.
 */
export function isRunAttached(
  task: Pick<Task, 'runId' | 'runAttachedAt'>,
  runArchived: boolean,
): boolean {
  return task.runId !== null && task.runAttachedAt !== null && !runArchived;
}
