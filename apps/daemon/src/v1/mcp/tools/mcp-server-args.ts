import { z } from 'zod';

import {
  MCP_SERVER_NAME_MAX,
  MCP_SERVER_NAME_RE,
} from '../../mcp-registry/mcp-registry.types';

/** The argument every MCP server tool names its server by. */
export const mcpServerNameArg = z
  .string()
  .max(MCP_SERVER_NAME_MAX)
  .regex(
    MCP_SERVER_NAME_RE,
    'lowercase letters and digits joined by single - or _',
  )
  .describe("The server's name in Geniro's list");

export const mcpServerScopeArg = z
  .enum(['global', 'project'])
  .describe(
    'global: the list every chat and team gets; project: a project\'s own list. Left out, the name is looked up in this chat\'s project first, then the global list',
  );

export const mcpServerProjectArg = z
  .string()
  .min(1)
  .max(64)
  .describe(
    "A project's id, for a project other than this chat's own; it is named on the card",
  );

/** `name`, `scope` and `project`, as every tool on one server takes them. */
export const mcpServerPlaceArgs = {
  name: mcpServerNameArg,
  scope: mcpServerScopeArg.optional(),
  project: mcpServerProjectArg.optional(),
};

/** The sentence every MCP server tool ends with about keys. */
export const MCP_KEYS_NEVER_PASS =
  'A key never passes through you: the user types it in Settings → MCP servers, and no answer shows one.';
