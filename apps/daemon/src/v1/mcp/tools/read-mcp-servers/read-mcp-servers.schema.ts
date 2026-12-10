import { z } from 'zod';

import { toolInputSchema } from '../tool-args';
import { mcpServerProjectArg } from '../mcp-server-args';

export const readMcpServersArgsSchema = z
  .object({
    project: mcpServerProjectArg
      .describe(
        "A project's id, to list that project's servers instead of this chat's project's",
      )
      .optional(),
    include_cli: z
      .boolean()
      .optional()
      .describe(
        'Also list the servers your CLIs define that are not in Geniro yet, each with the key move_mcp_servers takes',
      ),
  })
  .strict();

export function readMcpServersSchema(): Record<string, unknown> {
  return toolInputSchema(readMcpServersArgsSchema);
}
