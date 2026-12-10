import { z } from 'zod';

import { mcpServerPlaceArgs } from '../mcp-server-args';
import { toolInputSchema } from '../tool-args';

export const deleteMcpServerArgsSchema = z.object(mcpServerPlaceArgs).strict();

export function deleteMcpServerSchema(): Record<string, unknown> {
  return toolInputSchema(deleteMcpServerArgsSchema);
}
