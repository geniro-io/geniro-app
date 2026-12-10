import { HOST_SWITCH_MCP_SERVER_TOOL } from '../../../agents/chat.types';
import type { McpAgentSwitchArgs } from '../../../mcp-registry/mcp-registry.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { switchMcpServerInstructions } from './switch-mcp-server.instructions';
import { readSwitchMcpServerArgs } from './switch-mcp-server.reader';
import { switchMcpServerSchema } from './switch-mcp-server.schema';

export class SwitchMcpServerTool extends ResourceCardTool<McpAgentSwitchArgs> {
  readonly name = HOST_SWITCH_MCP_SERVER_TOOL;

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<McpAgentSwitchArgs> {
    return readSwitchMcpServerArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return switchMcpServerInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return switchMcpServerSchema();
  }
}
