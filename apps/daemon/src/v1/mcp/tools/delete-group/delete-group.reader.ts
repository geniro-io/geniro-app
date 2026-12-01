import type { z } from 'zod';

import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { deleteGroupArgsSchema } from './delete-group.schema';

export type DeleteGroupQuery = z.infer<typeof deleteGroupArgsSchema>;

export function readDeleteGroupArgs(
  args: Record<string, unknown>,
): ToolArgs<DeleteGroupQuery> {
  return readToolArgs(deleteGroupArgsSchema, args);
}
