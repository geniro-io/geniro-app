import { Injectable } from '@nestjs/common';

import {
  MCP_GRANT_SERVER_OPTION,
  MCP_GRANT_TOOL_OPTION,
  parseGatewayToolName,
} from '../utils/mcp-gateway';

interface RunGrants {
  tools: Set<string>;
  servers: Set<string>;
}

/**
 * "Allow in this chat" for gateway calls: a tool, or a whole registry server,
 * that no longer asks in this run. Memory only — a grant ends with the
 * daemon, and with the run.
 */
@Injectable()
export class McpGatewayGrants {
  private readonly runs = new Map<string, RunGrants>();

  /** Whether a gateway call needs no card in this run. */
  allows(runId: string, toolName: string): boolean {
    const call = parseGatewayToolName(toolName);
    const grants = this.runs.get(runId);
    if (call === null || grants === undefined) {
      return false;
    }
    return grants.servers.has(call.server) || grants.tools.has(toolName);
  }

  /**
   * Record the grant an option names; true when `optionId` was one of the
   * gateway's own options (so it is not the CLI's to remember).
   */
  grant(
    runId: string,
    toolName: string,
    optionId: string | undefined,
  ): boolean {
    const call = parseGatewayToolName(toolName);
    if (
      call === null ||
      (optionId !== MCP_GRANT_TOOL_OPTION &&
        optionId !== MCP_GRANT_SERVER_OPTION)
    ) {
      return false;
    }
    const grants = this.runs.get(runId) ?? {
      tools: new Set(),
      servers: new Set(),
    };
    this.runs.delete(runId);
    this.runs.set(runId, grants);
    for (const oldest of this.runs.keys()) {
      if (this.runs.size <= McpGatewayGrants.LIMIT) {
        break;
      }
      this.runs.delete(oldest);
    }
    if (optionId === MCP_GRANT_SERVER_OPTION) {
      grants.servers.add(call.server);
    } else {
      grants.tools.add(toolName);
    }
    return true;
  }

  /** Runs whose grants are kept at once; the oldest goes first. */
  private static readonly LIMIT = 500;

  forget(runId: string): void {
    this.runs.delete(runId);
  }
}
