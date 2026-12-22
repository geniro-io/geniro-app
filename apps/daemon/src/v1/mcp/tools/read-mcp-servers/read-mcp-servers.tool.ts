import { Logger } from '@nestjs/common';

import { HOST_READ_MCP_SERVERS_TOOL } from '../../../agents/chat.types';
import type { McpAgentToolsService } from '../../../mcp-registry/services/mcp-agent-tools.service';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { readMcpServersInstructions } from './read-mcp-servers.instructions';
import {
  readMcpServersText,
  readReadMcpServersArgs,
} from './read-mcp-servers.reader';
import { readMcpServersSchema } from './read-mcp-servers.schema';

/** `read_mcp_servers` — Geniro's MCP list as an agent may read it, offered to every member. */
export class ReadMcpServersTool extends BaseMcpTool {
  readonly name = HOST_READ_MCP_SERVERS_TOOL;
  private readonly logger = new Logger(ReadMcpServersTool.name);

  constructor(private readonly servers: McpAgentToolsService) {
    super();
  }

  protected isOffered(): boolean {
    return true;
  }

  protected instructions(): string {
    return readMcpServersInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return readMcpServersSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readReadMcpServersArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    try {
      const answer = await this.servers.read(context.runId, read.query);
      return answer.ok
        ? this.noteThenJson(readMcpServersText(answer.list))
        : this.text(`${answer.code}: ${answer.message}`, true);
    } catch (error) {
      this.logger.error(
        `run ${context.runId} could not read the MCP servers: ${error instanceof Error ? error.message : String(error)}`,
      );
      return this.failedInGeniro('read_mcp_servers failed internally.');
    }
  }
}
