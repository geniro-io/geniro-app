import { z } from 'zod';

import { mcpServerNameArg, mcpServerProjectArg } from '../mcp-server-args';
import { toolInputSchema } from '../tool-args';

export const moveMcpServersArgsSchema = z
  .object({
    servers: z
      .array(
        z
          .object({
            key: z
              .string()
              .min(1)
              .max(200)
              .describe(
                'The key read_mcp_servers (include_cli: true) gave the server',
              ),
            name: mcpServerNameArg
              .describe('The name to move it under; its found name by default')
              .optional(),
            to: z
              .enum(['global', 'project'])
              .optional()
              .describe(
                "Where it goes; by default where it was found (a folder's server into that folder's project)",
              ),
            project: mcpServerProjectArg.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

export function moveMcpServersSchema(): Record<string, unknown> {
  return toolInputSchema(moveMcpServersArgsSchema);
}
