import type { z } from 'zod';

import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { saveAgentArgsSchema } from './save-agent.schema';

export type SaveAgentQuery = z.infer<typeof saveAgentArgsSchema>;

export function readSaveAgentArgs(
  args: Record<string, unknown>,
): ToolArgs<SaveAgentQuery> {
  return readToolArgs(saveAgentArgsSchema, args);
}
