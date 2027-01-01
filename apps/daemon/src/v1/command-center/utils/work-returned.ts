import type { RunWire } from '../../agents/chat.types';
import type { CommandCenterColumn } from '../command-center.types';
import { heldForWork } from './board-column';

type ReturnedRun = Pick<
  RunWire,
  | 'status'
  | 'awaiting'
  | 'holdingFor'
  | 'subagentsOut'
  | 'monitorsOpen'
  | 'scriptWaits'
  | 'shellsOpen'
  | 'resetWakes'
>;

/**
 * Whether a started thread has nothing more coming: it finished, failed or was
 * stopped, and waits on neither the user nor anything of its own. `declared`
 * says its agent marked the work done, so a command still running (a server it
 * left) is not what it waits for.
 *
 * Reaching the board's done column is not required: a thread whose agent
 * recorded no outcome never does.
 */
export function workReturned(
  run: ReturnedRun,
  column: CommandCenterColumn,
  declared: boolean,
): boolean {
  if (run.awaiting !== null || (run.resetWakes ?? []).length > 0) {
    return false;
  }
  if (run.status === 'failed' || run.status === 'cancelled') {
    return true;
  }
  if (run.status !== 'completed' || heldForWork(run)) {
    return false;
  }
  return column === 'done' || (run.shellsOpen ?? 0) === 0 || declared;
}
