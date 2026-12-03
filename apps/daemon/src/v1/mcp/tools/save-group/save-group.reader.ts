import type { z } from 'zod';

import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { saveGroupArgsSchema } from './save-group.schema';

export type SaveGroupQuery = z.infer<typeof saveGroupArgsSchema>;

export function readSaveGroupArgs(
  args: Record<string, unknown>,
): ToolArgs<SaveGroupQuery> {
  return readToolArgs(saveGroupArgsSchema, args);
}
