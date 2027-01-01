import type { RunWire } from '../../agents/chat.types';
import type { TaskStatus } from '../../tasks/tasks.types';
import type { CommandCenterColumn } from '../command-center.types';

type BoardRun = Pick<
  RunWire,
  | 'status'
  | 'awaiting'
  | 'outcome'
  | 'pullRequests'
  | 'holdingFor'
  | 'shellsOpen'
  | 'subagentsOut'
  | 'monitorsOpen'
  | 'monitorsStopped'
  | 'scriptWaits'
  | 'newestShellOpenedAt'
  | 'flag'
>;

/** Whether a settled thread still waits on a turn, sub-agents, a monitor or a script of its own. */
export function heldForWork(
  run: Pick<
    BoardRun,
    'holdingFor' | 'subagentsOut' | 'monitorsOpen' | 'scriptWaits'
  >,
): boolean {
  return (
    (run.holdingFor ?? 0) > 0 ||
    (run.subagentsOut ?? 0) > 0 ||
    (run.monitorsOpen ?? 0) > 0 ||
    (run.scriptWaits ?? []).length > 0
  );
}

function commandRunning(run: BoardRun): boolean {
  return (run.shellsOpen ?? 0) > 0;
}

/** Whether a detached command still out was started after the thread's known finish. */
function commandStartedAfterFinish(run: BoardRun): boolean {
  const finishedAt = run.outcome?.at ?? null;
  const startedAt = run.newestShellOpenedAt ?? null;
  return (
    commandRunning(run) &&
    finishedAt !== null &&
    startedAt !== null &&
    Date.parse(startedAt) > Date.parse(finishedAt)
  );
}

/**
 * The board column a thread sits in. In order: waiting on the user; working
 * (its run is running, or it settled while a turn it holds, a background
 * sub-agent, a monitor it started, or a detached command it started after its
 * finish is still out); done (its card is Done or the thread recorded how it
 * ended); working (it settled while a detached command it started still runs,
 * and it is not done); in review (its card is In review, or it opened a pull
 * request); idle. A thread with no card is placed by its pull requests and
 * outcome alone. A thread with a monitor out has not finished, so it is never
 * done, and so never announced as done; nor is one that went on to start a
 * command after it finished, while that command runs. A command started before
 * the finish, or one whose finish time is not known, leaves it done. A flag its
 * agent raised for the user (`notify_user`) makes a settled thread done only
 * once nothing it started is still out: a flag never moves a thread out of
 * working, so its monitor or command keeps showing beside the flag; nor does it
 * make a thread done whose monitor the user stopped before its agent heard of it.
 */
export function boardColumnOf(
  run: BoardRun,
  taskStatus: TaskStatus | null,
): CommandCenterColumn {
  if (run.awaiting !== null) {
    return 'waiting';
  }
  if (
    run.status === 'running' ||
    (run.status === 'completed' &&
      (heldForWork(run) || commandStartedAfterFinish(run)))
  ) {
    return 'working';
  }
  if (taskStatus === 'done' || run.outcome !== null) {
    return 'done';
  }
  if (run.status === 'completed' && commandRunning(run)) {
    return 'working';
  }
  if (
    run.status === 'completed' &&
    (run.flag ?? null) !== null &&
    (run.monitorsStopped ?? 0) === 0
  ) {
    return 'done';
  }
  if (
    taskStatus === 'in_review' ||
    run.pullRequests.some((pullRequest) => pullRequest.opened)
  ) {
    return 'in_review';
  }
  return 'idle';
}

/**
 * Whether the board names a finish for a thread — the one the Inbox draws and
 * Dismiss puts away: it is done, or its agent raised a flag for the user that
 * still stands. A flag never moves the thread's column: a thread on a monitor
 * stays working with its flag beside it, and one asking the user is the
 * question's, not the flag's.
 */
export function finishStands(
  run: Pick<RunWire, 'flag'>,
  column: CommandCenterColumn,
): boolean {
  return (
    column === 'done' || (column !== 'waiting' && (run.flag ?? null) !== null)
  );
}
