import { readRestartContinuation } from '../../agents/utils/run-restart-continuation';
import type { Run } from '../../runs/entity/run.entity';
import { scheduleSlug } from '../../schedules/utils/schedule-names';
import type { TriggerSource } from '../triggers.types';

const TITLE_MAX_CHARS = 80;

/** Whether a turn of the chat runs; one Geniro stopped with holds until somebody says to go on. */
export function isWorking({
  status,
  restartContinuation,
}: Pick<Run, 'status' | 'restartContinuation'>): boolean {
  return (
    status === 'running' &&
    readRestartContinuation(restartContinuation ?? null)?.held !== true
  );
}

/** The chat's first name, until its agent gives it one: the message's first line. */
export function triggerTitle(text: string): string {
  const line = text.trim().split('\n', 1)[0]!.trim();
  return line.length > TITLE_MAX_CHARS
    ? `${line.slice(0, TITLE_MAX_CHARS - 1)}…`
    : line;
}

/** The branch a start's worktree is cut on; main adds a suffix when the name is taken. */
export function triggerBranchName(
  source: TriggerSource,
  text: string,
  at: Date,
): string {
  const stamp = at.toISOString().slice(0, 16).replace(/[-:]/g, '');
  return `geniro/${source}-${scheduleSlug(triggerTitle(text))}-${stamp.replace('T', '-')}`;
}
