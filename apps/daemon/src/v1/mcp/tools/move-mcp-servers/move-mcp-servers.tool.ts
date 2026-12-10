import { HOST_MOVE_MCP_SERVERS_TOOL } from '../../../agents/chat.types';
import type { McpAgentMoveArgs } from '../../../mcp-registry/mcp-registry.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { moveMcpServersInstructions } from './move-mcp-servers.instructions';
import { readMoveMcpServersArgs } from './move-mcp-servers.reader';
import { moveMcpServersSchema } from './move-mcp-servers.schema';

export class MoveMcpServersTool extends ResourceCardTool<McpAgentMoveArgs> {
  readonly name = HOST_MOVE_MCP_SERVERS_TOOL;

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<McpAgentMoveArgs> {
    return readMoveMcpServersArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return moveMcpServersInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return moveMcpServersSchema();
  }
}
