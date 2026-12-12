import { MCP_GATEWAY_DROPS, type McpGatewayDrop } from '../mcp-registry.types';
import { MCP_TASKS_EXTENSION } from './mcp-task-call';

/** Skills over MCP (SEP-2640): the server serves agent skills as resources. */
export const MCP_SKILLS_EXTENSION = 'io.modelcontextprotocol/skills';

const DROPPED_BY_EXTENSION: Readonly<Record<string, McpGatewayDrop>> = {
  [MCP_SKILLS_EXTENSION]: 'skills',
  [MCP_TASKS_EXTENSION]: 'tasks',
};

/**
 * What a server declares that reaches a CLI only through the CLI's own copy:
 * the gateway serves tools, prompts and resources under a server of its own,
 * which declares none of the server's extensions, and follows an McpTask to
 * its end itself.
 */
export function gatewayDropsOf(
  extensions: readonly string[],
): McpGatewayDrop[] {
  const dropped = new Set(
    extensions.flatMap((id) => {
      const drop = DROPPED_BY_EXTENSION[id];
      return drop === undefined ? [] : [drop];
    }),
  );
  return MCP_GATEWAY_DROPS.filter((drop) => dropped.has(drop));
}

const LOSS: Readonly<Record<McpGatewayDrop, string>> = {
  skills: 'does not load the skills it offers',
  tasks:
    'waits for its long tasks to finish instead of running them in the background',
};

/** What an agent is told a server loses through the gateway, or null when nothing. */
export function gatewayDropsSentence(
  drops: readonly McpGatewayDrop[],
): string | null {
  if (drops.length === 0) {
    return null;
  }
  return `Through Geniro, Claude ${drops.map((drop) => LOSS[drop]).join(' and ')}; only Claude's own copy of the server has them.`;
}
