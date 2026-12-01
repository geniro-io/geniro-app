import type { z } from 'zod';

import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { exportTeamArgsSchema } from './export-team.schema';

export type ExportTeamQuery = z.infer<typeof exportTeamArgsSchema>;

export function readExportTeamArgs(
  args: Record<string, unknown>,
): ToolArgs<ExportTeamQuery> {
  return readToolArgs(exportTeamArgsSchema, args);
}
