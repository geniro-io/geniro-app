import type { McpAgentSwitchArgs } from '../../../mcp-registry/mcp-registry.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { switchMcpServerArgsSchema } from './switch-mcp-server.schema';

export function readSwitchMcpServerArgs(
  args: Record<string, unknown>,
): ToolArgs<McpAgentSwitchArgs> {
  return readToolArgs(switchMcpServerArgsSchema, args);
}
