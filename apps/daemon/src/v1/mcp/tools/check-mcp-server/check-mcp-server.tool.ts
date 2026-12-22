import { Logger } from '@nestjs/common';

import { HOST_CHECK_MCP_SERVER_TOOL } from '../../../agents/chat.types';
import type { McpAgentToolsService } from '../../../mcp-registry/services/mcp-agent-tools.service';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { checkMcpServerInstructions } from './check-mcp-server.instructions';
import {
  checkMcpServerText,
  readCheckMcpServerArgs,
} from './check-mcp-server.reader';
import { checkMcpServerSchema } from './check-mcp-server.schema';

/** `check_mcp_server` — reach one approved server now, offered to every member. */
export class CheckMcpServerTool extends BaseMcpTool {
  readonly name = HOST_CHECK_MCP_SERVER_TOOL;
  private readonly logger = new Logger(CheckMcpServerTool.name);

  constructor(private readonly servers: McpAgentToolsService) {
    super();
  }

  protected isOffered(): boolean {
    return true;
  }

  protected instructions(): string {
    return checkMcpServerInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return checkMcpServerSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readCheckMcpServerArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    try {
      const answer = await this.servers.check(context.runId, read.query);
      return answer.ok
        ? this.noteThenJson(checkMcpServerText(answer.server))
        : this.text(`${answer.code}: ${answer.message}`, true);
    } catch (error) {
      this.logger.error(
        `run ${context.runId} could not check an MCP server: ${error instanceof Error ? error.message : String(error)}`,
      );
      return this.failedInGeniro('check_mcp_server failed internally.');
    }
  }
}
