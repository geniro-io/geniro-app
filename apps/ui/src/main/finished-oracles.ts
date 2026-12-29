import type { DaemonHandle } from '../shared/contracts';
import { readFinishedScheduleFires } from './finished-schedule-fires';
import { readFinishedTasks } from './finished-tasks';
import { finishedChats } from './machine-chats/finished-chats';
import type { FinishedOracle } from './worktree-service';

/** Who says that a worktree's work is over, for each kind of owner. With no daemon nobody says, and nothing is removed. */
export function finishedOracles(handle: () => DaemonHandle | null): {
  task: FinishedOracle;
  'schedule-fire': FinishedOracle;
  chat: FinishedOracle;
} {
  const asked =
    (
      read: (
        handle: DaemonHandle,
        ids: string[],
      ) => Promise<ReadonlySet<string> | null>,
    ): FinishedOracle =>
    async (ids) => {
      const daemon = handle();
      return daemon === null ? null : read(daemon, ids);
    };
  return {
    task: asked(readFinishedTasks),
    'schedule-fire': asked(readFinishedScheduleFires),
    chat: finishedChats(handle),
  };
}
