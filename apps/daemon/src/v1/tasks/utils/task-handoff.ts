import { parseJsonColumn } from '../../agents/utils/json-util';
import { type TaskHandoff, TaskHandoffSchema } from '../tasks.types';

export function readHandoff(raw: string | null): TaskHandoff | null {
  const parsed =
    raw === null ? null : TaskHandoffSchema.safeParse(parseJsonColumn(raw));
  return parsed?.success ? parsed.data : null;
}
