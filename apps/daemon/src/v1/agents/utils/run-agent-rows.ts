import { z } from 'zod';

import { type RunAgentRow, RunAgentRowSchema } from '../chat.types';

/** `Run.agentRows` as it stands; an unreadable column reads as none. */
export function wireAgentRows(column: string | null): RunAgentRow[] {
  if (column === null) {
    return [];
  }
  try {
    const parsed = z.array(RunAgentRowSchema).safeParse(JSON.parse(column));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}
