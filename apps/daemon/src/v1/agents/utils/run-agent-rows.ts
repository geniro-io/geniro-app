import { z } from 'zod';

import { type RunAgentRow, RunAgentRowSchema } from '../chat.types';
import { readColumn } from './json-util';

/** `Run.agentRows` as it stands; an unreadable column reads as none. */
export function wireAgentRows(column: string | null): RunAgentRow[] {
  return readColumn(column, z.array(RunAgentRowSchema)) ?? [];
}
