import { parseJsonColumn } from '../../agents/utils/json-util';
import { type TaskHandoff, TaskHandoffSchema } from '../tasks.types';

/** The call that finishes a task of an epic, whole: what its agent is shown, so its first try is not refused. */
export const EPIC_TASK_FINISH_EXAMPLE = `update_task(${JSON.stringify({
  status: 'in_review',
  report: 'your full report',
  handoff: {
    changed: 'what this task changed',
    follow: 'what the tasks after it must follow or know',
    left_plan: 'where the work left the plan, or Nothing',
  },
})})`;

export function readHandoff(raw: string | null): TaskHandoff | null {
  const parsed =
    raw === null ? null : TaskHandoffSchema.safeParse(parseJsonColumn(raw));
  return parsed?.success ? parsed.data : null;
}
