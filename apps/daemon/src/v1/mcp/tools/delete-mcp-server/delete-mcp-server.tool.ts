import { HOST_DELETE_MCP_SERVER_TOOL } from '../../../agents/chat.types';
import type { McpAgentPlaceArgs } from '../../../mcp-registry/mcp-registry.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { deleteMcpServerInstructions } from './delete-mcp-server.instructions';
import { readDeleteMcpServerArgs } from './delete-mcp-server.reader';
import { deleteMcpServerSchema } from './delete-mcp-server.schema';

export class DeleteMcpServerTool extends ResourceCardTool<McpAgentPlaceArgs> {
  readonly name = HOST_DELETE_MCP_SERVER_TOOL;

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<McpAgentPlaceArgs> {
    return readDeleteMcpServerArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return deleteMcpServerInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return deleteMcpServerSchema();
  }
}
