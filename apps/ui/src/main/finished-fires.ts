import type { DaemonHandle } from '../shared/contracts';
import { readFinishedIds } from './finished-ids';
import { isTriggerStart } from './trigger-conductor';

/**
 * Which of these fires' work is finished, a schedule's and a message's alike,
 * each asked of the part of the daemon that knows it — or null when none could
 * answer, which every caller reads as "collect nothing".
 *
 * TWIN PARSER: the replies of `POST /v1/schedules/worktrees/finished` and
 * `POST /v1/triggers/worktrees/finished` in the daemon.
 */
export async function readFinishedFires(
  handle: DaemonHandle,
  fireIds: readonly string[],
  timeoutMs?: number,
): Promise<ReadonlySet<string> | null> {
  const started = fireIds.filter(isTriggerStart);
  const scheduled = fireIds.filter((id) => !isTriggerStart(id));
  const answers = await Promise.all([
    scheduled.length === 0
      ? null
      : readFinishedIds(
          handle,
          '/v1/schedules/worktrees/finished',
          { asked: 'fireIds', answered: 'finished' },
          scheduled,
          timeoutMs,
        ),
    started.length === 0
      ? null
      : readFinishedIds(
          handle,
          '/v1/triggers/worktrees/finished',
          { asked: 'startIds', answered: 'finished' },
          started,
          timeoutMs,
        ),
  ]);
  const heard = answers.filter((answer) => answer !== null);
  return heard.length === 0
    ? null
    : new Set(heard.flatMap((answer) => [...answer]));
}
