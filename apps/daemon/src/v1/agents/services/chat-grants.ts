import { Injectable } from '@nestjs/common';

import { AGENT_GRANT_OPTION, calledAgentOf } from '../utils/host-agent-calls';
import { HOST_MCP_SERVER_NAME } from '../utils/host-question';
import {
  MCP_GRANT_SERVER_OPTION,
  MCP_GRANT_TOOL_OPTION,
  parseGatewayToolName,
} from '../utils/mcp-gateway';
import {
  COMMAND_GRANT_OPTION,
  commandGranted,
  commandGrantPrefix,
  EDIT_GRANT_OPTION,
  editInFolder,
  type ScriptAction,
} from '../utils/script-action-policy';

interface RunGrants {
  /** Agents called without a card, by the name the call gave. */
  agents: Set<string>;
  tools: Set<string>;
  servers: Set<string>;
  /** Command prefixes a script's `sh.run` may run without a card. */
  commands: Set<string>;
  /** Folders a script's `fs.edit` and `fs.write` may change files in without a card. */
  editFolders: Set<string>;
}

/**
 * "Allow in this chat": a class of call and its place that no longer asks in
 * this run — a gateway tool or a whole registry server, a script's commands
 * starting with one prefix, and a script's file changes in one folder. Memory only — a grant ends with the
 * daemon, and with the run.
 */
@Injectable()
export class ChatGrants {
  private readonly runs = new Map<string, RunGrants>();
  /** Chats that may call no agent new to them, by the names of those already there. */
  private readonly declined = new Map<string, ReadonlySet<string>>();
  /** Calls let past the permission card because they would be refused anyway. */
  private readonly unasked = new Map<string, Set<string>>();

  /** Whether a gateway call, or a call of an agent, needs no card in this run. */
  allows(runId: string, toolName: string, input?: unknown): boolean {
    const grants = this.runs.get(runId);
    const agent = calledAgentOf(HOST_MCP_SERVER_NAME, toolName, input);
    if (agent !== null) {
      return (
        this.allowsAgent(runId, agent) || this.refusesUnasked(runId, agent)
      );
    }
    if (grants === undefined) {
      return false;
    }
    const call = parseGatewayToolName(toolName);
    if (call === null) {
      return false;
    }
    return grants.servers.has(call.server) || grants.tools.has(toolName);
  }

  /** Whether calling this agent needs no card in this run. */
  allowsAgent(runId: string, agent: string): boolean {
    return (
      this.runs.get(runId)?.agents.has(agent.trim().toLowerCase()) ?? false
    );
  }

  /** The user pressed Start on these agents: what "Always in this chat" gives each. */
  grantAgents(runId: string, names: readonly string[]): void {
    const { agents } = this.grantsOf(runId);
    for (const name of names) {
      agents.add(name.trim().toLowerCase());
    }
  }

  /** The user said "Not now": a call of an agent outside `here` is refused, so no card asks about it. */
  declineNewAgents(runId: string, here: ReadonlySet<string>): void {
    this.declined.set(runId, here);
  }

  declinesNewAgents(runId: string): boolean {
    return this.declined.has(runId);
  }

  liftDecline(runId: string): void {
    this.declined.delete(runId);
  }

  /** The chat's work has ended: a call let past its card and never made is not coming any more. */
  forgetUnasked(runId: string): void {
    this.unasked.delete(runId);
  }

  /** Whether this call came past the card only because it was to be refused; asked once per call. */
  takeUnasked(runId: string, agent: string): boolean {
    return this.unasked.get(runId)?.delete(agent.trim().toLowerCase()) ?? false;
  }

  private refusesUnasked(runId: string, agent: string): boolean {
    const here = this.declined.get(runId);
    if (here === undefined || here.has(agent)) {
      this.unasked.get(runId)?.delete(agent);
      return false;
    }
    const unasked = this.unasked.get(runId) ?? new Set<string>();
    unasked.add(agent);
    this.unasked.set(runId, unasked);
    return true;
  }

  /** Whether a script's command needs no card in this run. */
  allowsCommand(runId: string, command: string): boolean {
    const grants = this.runs.get(runId);
    return (
      grants !== undefined &&
      [...grants.commands].some((prefix) => commandGranted(prefix, command))
    );
  }

  /** Whether a script's file change needs no card in this run. */
  allowsEdit(
    runId: string,
    action: Extract<ScriptAction, { class: 'edit' }>,
  ): boolean {
    const grants = this.runs.get(runId);
    return (
      grants !== undefined &&
      editInFolder(action) &&
      grants.editFolders.has(action.folder)
    );
  }

  /**
   * Record the grant an option names; true when `optionId` was one of
   * Geniro's own options (so it is not the CLI's to remember). `action` is
   * the script's call a card was raised for.
   */
  grant(
    runId: string,
    toolName: string,
    optionId: string | undefined,
    action?: ScriptAction,
    input?: unknown,
  ): boolean {
    if (optionId === AGENT_GRANT_OPTION) {
      const agent = calledAgentOf(HOST_MCP_SERVER_NAME, toolName, input);
      if (agent === null) {
        return false;
      }
      this.grantsOf(runId).agents.add(agent);
      return true;
    }
    if (optionId === EDIT_GRANT_OPTION) {
      if (action?.class !== 'edit' || !editInFolder(action)) {
        return false;
      }
      this.grantsOf(runId).editFolders.add(action.folder);
      return true;
    }
    if (optionId === COMMAND_GRANT_OPTION) {
      const prefix =
        action?.class === 'command' ? commandGrantPrefix(action.command) : null;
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
      agents: new Set(),
      tools: new Set(),
      servers: new Set(),
      commands: new Set(),
      editFolders: new Set(),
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
    this.declined.delete(runId);
    this.unasked.delete(runId);
  }
}
