import type { McpAgentMoveArgs } from '../../../mcp-registry/mcp-registry.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { moveMcpServersArgsSchema } from './move-mcp-servers.schema';

export function readMoveMcpServersArgs(
  args: Record<string, unknown>,
): ToolArgs<McpAgentMoveArgs> {
  return readToolArgs(moveMcpServersArgsSchema, args);
}
