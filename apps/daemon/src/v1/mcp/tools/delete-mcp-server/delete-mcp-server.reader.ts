import type { McpAgentPlaceArgs } from '../../../mcp-registry/mcp-registry.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { deleteMcpServerArgsSchema } from './delete-mcp-server.schema';

export function readDeleteMcpServerArgs(
  args: Record<string, unknown>,
): ToolArgs<McpAgentPlaceArgs> {
  return readToolArgs(deleteMcpServerArgsSchema, args);
}
