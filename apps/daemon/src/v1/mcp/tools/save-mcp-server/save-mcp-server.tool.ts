import { HOST_SAVE_MCP_SERVER_TOOL } from '../../../agents/chat.types';
import type { McpAgentSaveArgs } from '../../../mcp-registry/mcp-registry.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { saveMcpServerInstructions } from './save-mcp-server.instructions';
import { readSaveMcpServerArgs } from './save-mcp-server.reader';
import { saveMcpServerSchema } from './save-mcp-server.schema';

export class SaveMcpServerTool extends ResourceCardTool<McpAgentSaveArgs> {
  readonly name = HOST_SAVE_MCP_SERVER_TOOL;

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<McpAgentSaveArgs> {
    return readSaveMcpServerArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return saveMcpServerInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return saveMcpServerSchema();
  }
}
