import { Injectable } from '@nestjs/common';

import type { AgentKind } from '../../runs/runs.types';

/** What one turn asks the gateway for. */
export interface McpGatewayTurnQuery {
  runId: string;
  memberId: string;
  projectId: string | null;
  agent: AgentKind;
  /** The CLI profile the turn runs in; null for the CLI's default. */
  configDir: string | null;
  cwd: string;
  /** Registry server ids the member switched off (`TeamMember.mcpRegistryDisabled`). */
  memberDisabled: readonly string[];
  readOnly: boolean;
}

export interface McpGatewayTurnServers {
  /** The registry names this turn is offered, each served as `geniro_<name>`. */
  servers: readonly string[];
  /**
   * The CLI's own copies to switch off on this turn, by the name the CLI lists
   * them under: servers moved into Geniro whose Geniro copy is ready.
   */
  cliOff: readonly string[];
}

export interface McpGatewayProvider {
  forTurn(query: McpGatewayTurnQuery): Promise<McpGatewayTurnServers>;
}

const NONE: McpGatewayTurnServers = { servers: [], cliOff: [] };

/**
 * The seam the registry fills (`v1/mcp-registry` imports `v1/agents`, never
 * the other way round): which registry servers a turn gets, and which CLI
 * copies it runs without. With no registry registered, a turn gets none.
 */
@Injectable()
export class McpGatewayDirectory {
  private provider: McpGatewayProvider | null = null;

  use(provider: McpGatewayProvider): void {
    this.provider = provider;
  }

  async forTurn(query: McpGatewayTurnQuery): Promise<McpGatewayTurnServers> {
    return this.provider === null ? NONE : this.provider.forTurn(query);
  }
}
