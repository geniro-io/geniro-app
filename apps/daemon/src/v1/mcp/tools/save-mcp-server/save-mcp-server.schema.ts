import { z } from 'zod';

import { SECRETS_NOUN } from '../../../../utils/host-noun';
import {
  MCP_AUTH_KINDS,
  MCP_TRANSPORTS,
} from '../../../mcp-registry/mcp-registry.types';
import {
  mcpServerNameArg,
  mcpServerProjectArg,
  mcpServerScopeArg,
} from '../mcp-server-args';
import { toolInputSchema } from '../tool-args';

const ENV_NAME = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/);
const HEADER_NAME = z.string().regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,128}$/);

export const saveMcpServerArgsSchema = z
  .object({
    name: mcpServerNameArg,
    scope: mcpServerScopeArg.describe(
      "global: every chat and team gets it; project: this chat's project, or the one project names",
    ),
    project: mcpServerProjectArg.optional(),
    command: z
      .string()
      .min(1)
      .max(4096)
      .optional()
      .describe('A command server: the program to start, e.g. npx'),
    args: z
      .array(z.string().max(4096))
      .max(200)
      .optional()
      .describe(
        "A command server's arguments; they replace the current ones. A remote server refuses them",
      ),
    env: z
      .record(ENV_NAME, z.string().max(4096))
      .optional()
      .describe(
        "A command server's settings written into the file (paths, flags, addresses); replaces the current ones. A key goes in secret_env instead. A remote server refuses env",
      ),
    secret_env: z
      .array(ENV_NAME)
      .max(50)
      .optional()
      .describe(
        `A command server's env names whose values are keys: the user types each on the MCP servers page, and it is kept in ${SECRETS_NOUN}. A remote server refuses it`,
      ),
    url: z
      .url()
      .max(2048)
      .optional()
      .describe('A remote server: its http(s) address'),
    transport: z.enum(MCP_TRANSPORTS).optional(),
    headers: z
      .record(HEADER_NAME, z.string().max(4096))
      .optional()
      .describe(
        "A remote server's headers written into the file with their values, shown on the card (e.g. X-Region: eu-west-1); replaces the current ones. Authorization or any key goes in secret_headers instead. A command server refuses them",
      ),
    secret_headers: z
      .array(HEADER_NAME)
      .max(50)
      .optional()
      .describe(
        `A remote server's header names whose values are keys (Authorization and the like): the user types each on the MCP servers page, and it is kept in ${SECRETS_NOUN}. A command server refuses them`,
      ),
    auth: z
      .enum(MCP_AUTH_KINDS)
      .optional()
      .describe(
        'oauth: the user signs in with the service on the MCP servers page; key: a key in a header; none',
      ),
    enabled: z.boolean().optional(),
  })
  .strict();

export function saveMcpServerSchema(): Record<string, unknown> {
  return toolInputSchema(saveMcpServerArgsSchema);
}
