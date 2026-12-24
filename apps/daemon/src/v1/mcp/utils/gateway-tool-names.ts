import { createHash } from 'node:crypto';

import type { Client, Tool } from '@modelcontextprotocol/client';

type ListingOptions = Parameters<Client['listTools']>[1];

/** The longest tool name a CLI's model API accepts, `mcp__<server>__<tool>` included. */
export const MCP_TOOL_NAME_LIMIT = 64;

const HASH_CHARS = 8;

/**
 * The name a gateway server lists a tool under: as the server names it, or —
 * when `mcp__<serverName>__<tool>` would pass {@link MCP_TOOL_NAME_LIMIT} — cut
 * short with a stable hash suffix, mapped back by {@link originalToolName}.
 */
export function listedToolName(serverName: string, tool: string): string {
  const room = MCP_TOOL_NAME_LIMIT - `mcp__${serverName}__`.length;
  if (tool.length <= room) {
    return tool;
  }
  const hash = createHash('sha256')
    .update(tool)
    .digest('hex')
    .slice(0, HASH_CHARS);
  return `${tool.slice(0, Math.max(1, room - HASH_CHARS - 1))}_${hash}`;
}

/** The server's own name for a listed tool name, among the tools it offers. */
export function originalToolName(
  serverName: string,
  listed: string,
  tools: readonly string[],
): string | null {
  if (tools.includes(listed)) {
    return listed;
  }
  return (
    tools.find((tool) => listedToolName(serverName, tool) === listed) ?? null
  );
}

const MAX_TOOL_PAGES = 50;

/** Every tool a server offers, across the pages of its listing. */
export async function allTools(
  client: Client,
  options?: ListingOptions,
): Promise<Tool[]> {
  const tools: Tool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_TOOL_PAGES; page += 1) {
    const listed = await client.listTools(
      cursor === undefined ? undefined : { cursor },
      options,
    );
    tools.push(...listed.tools);
    cursor = listed.nextCursor;
    if (cursor === undefined) {
      break;
    }
  }
  return tools;
}
