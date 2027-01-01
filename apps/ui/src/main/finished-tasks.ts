import type { DaemonHandle } from '../shared/contracts';
import { readFinishedIds } from './finished-ids';

/**
 * Which of these tasks' work is finished, asked of the daemon — or null when
 * it could not answer, which every caller reads as "collect nothing".
 *
 * The question belongs to the daemon because both halves of it are its rows:
 * whether the card is Done, and whether the run on it is still working. This
 * process knows only which worktrees exist.
 *
 * TWIN PARSER: `FinishedTasksDto` in
 * `apps/daemon/src/v1/tasks/dto/task-run.dto.ts`. This process imports no
 * daemon source and not the generated client (that one is the renderer's), so
 * the reply is read defensively rather than typed — the same stance
 * `autopilot-conductor.ts` takes for the queue. Change one and change the
 * other.
 */
export function readFinishedTasks(
  handle: DaemonHandle,
  taskIds: readonly string[],
  timeoutMs?: number,
): Promise<ReadonlySet<string> | null> {
  return readFinishedIds(
    handle,
    '/v1/tasks/finished',
    { asked: 'taskIds', answered: 'taskIds' },
    taskIds,
    timeoutMs,
  );
}
