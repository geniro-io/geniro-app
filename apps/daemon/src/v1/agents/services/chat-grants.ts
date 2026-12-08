import { Injectable } from '@nestjs/common';

import {
  MCP_GRANT_SERVER_OPTION,
  MCP_GRANT_TOOL_OPTION,
  parseGatewayToolName,
} from '../utils/mcp-gateway';
import {
  COMMAND_GRANT_OPTION,
  commandGranted,
  commandGrantPrefix,
} from '../utils/script-action-policy';

interface RunGrants {
  tools: Set<string>;
  servers: Set<string>;
  /** Command prefixes a script's `sh.run` may run without a card. */
  commands: Set<string>;
}

/**
 * "Allow in this chat": a class of call and its place that no longer asks in
 * this run — a gateway tool or a whole registry server, and a script's
 * commands starting with one prefix. Memory only — a grant ends with the
 * daemon, and with the run.
 */
@Injectable()
export class ChatGrants {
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

  /** Whether a script's command needs no card in this run. */
  allowsCommand(runId: string, command: string): boolean {
    const grants = this.runs.get(runId);
    return (
      grants !== undefined &&
      [...grants.commands].some((prefix) => commandGranted(prefix, command))
    );
  }

  /**
   * Record the grant an option names; true when `optionId` was one of
   * Geniro's own options (so it is not the CLI's to remember). `command` is
   * the command line a script's card was raised for.
   */
  grant(
    runId: string,
    toolName: string,
    optionId: string | undefined,
    command?: string,
  ): boolean {
    if (optionId === COMMAND_GRANT_OPTION) {
      const prefix = command === undefined ? null : commandGrantPrefix(command);
      if (prefix === null) {
        return false;
      }
      this.grantsOf(runId).commands.add(prefix);
      return true;
    }
    const call = parseGatewayToolName(toolName);
    if (
      call === null ||
      (optionId !== MCP_GRANT_TOOL_OPTION &&
        optionId !== MCP_GRANT_SERVER_OPTION)
    ) {
      return false;
    }
    const grants = this.grantsOf(runId);
    if (optionId === MCP_GRANT_SERVER_OPTION) {
      grants.servers.add(call.server);
    } else {
      grants.tools.add(toolName);
    }
    return true;
  }

  /** This run's grants, kept newest; the oldest run past the limit goes. */
  private grantsOf(runId: string): RunGrants {
    const grants = this.runs.get(runId) ?? {
      tools: new Set(),
      servers: new Set(),
      commands: new Set(),
    };
    this.runs.delete(runId);
    this.runs.set(runId, grants);
    for (const oldest of this.runs.keys()) {
      if (this.runs.size <= ChatGrants.LIMIT) {
        break;
      }
      this.runs.delete(oldest);
    }
    return grants;
  }

  /** Runs whose grants are kept at once; the oldest goes first. */
  private static readonly LIMIT = 500;

  forget(runId: string): void {
    this.runs.delete(runId);
  }
}
