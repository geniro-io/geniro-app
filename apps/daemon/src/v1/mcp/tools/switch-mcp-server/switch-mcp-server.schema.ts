import { z } from 'zod';

import { mcpServerPlaceArgs } from '../mcp-server-args';
import { toolInputSchema } from '../tool-args';

export const switchMcpServerArgsSchema = z
  .object({
    ...mcpServerPlaceArgs,
    on: z.boolean().describe('true turns it on, false turns it off'),
    where: z
      .enum(['everywhere', 'project'])
      .default('everywhere')
      .describe(
        "everywhere: the server's own switch; project: a global server in one project only (this chat's, or the one project names)",
      ),
  })
  .strict();

export function switchMcpServerSchema(): Record<string, unknown> {
  return toolInputSchema(switchMcpServerArgsSchema);
}
