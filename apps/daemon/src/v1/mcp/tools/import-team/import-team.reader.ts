import type { z } from 'zod';

import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { importTeamArgsSchema } from './import-team.schema';

export type ImportTeamQuery = z.infer<typeof importTeamArgsSchema>;

export function readImportTeamArgs(
  args: Record<string, unknown>,
): ToolArgs<ImportTeamQuery> {
  return readToolArgs(importTeamArgsSchema, args);
}
