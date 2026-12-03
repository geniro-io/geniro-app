import type { z } from 'zod';

import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { deleteTeamArgsSchema } from './delete-team.schema';

export type DeleteTeamQuery = z.infer<typeof deleteTeamArgsSchema>;

export function readDeleteTeamArgs(
  args: Record<string, unknown>,
): ToolArgs<DeleteTeamQuery> {
  return readToolArgs(deleteTeamArgsSchema, args);
}
