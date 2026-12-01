import type { z } from 'zod';

import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { deletePluginArgsSchema } from './delete-plugin.schema';

export type DeletePluginQuery = z.infer<typeof deletePluginArgsSchema>;

export function readDeletePluginArgs(
  args: Record<string, unknown>,
): ToolArgs<DeletePluginQuery> {
  return readToolArgs(deletePluginArgsSchema, args);
}
