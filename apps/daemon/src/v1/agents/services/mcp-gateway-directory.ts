import { Injectable } from '@nestjs/common';

import type { AgentKind } from '../../runs/runs.types';

/** Where a CLI runs: what decides which registry servers it gets and which of its own copies are off. */
export interface McpGatewayPlaceQuery {
  projectId: string | null;
  agent: AgentKind;
  /** The CLI profile the turn runs in; null for the CLI's default. */
  configDir: string | null;
  cwd: string;
  /** Registry server ids the member switched off (`TeamMember.mcpRegistryDisabled`). */
  memberDisabled: readonly string[];
}

/** What one turn asks the gateway for. */
export interface McpGatewayTurnQuery extends McpGatewayPlaceQuery {
  runId: string;
  memberId: string;
  readOnly: boolean;
}

/**
 * What a turn is told about a Geniro server that is not working: left out of
 * the turn or given to it while its last connection failed (`copy` null), or
 * kept beside the CLI's own copy, which stays on.
 */
export interface McpGatewayTurnNote {
  server: string;
  /** The CLI copy left on in its place; null when none is. */
  copy: string | null;
  reason: string;
  /** The project whose own Geniro server this is; absent for a global one. */
  project?: { id: string; name: string };
}

/** CLI copies a turn loads beside a working Geniro server at the same address. */
export interface McpGatewaySameServer {
  server: string;
  copies: readonly string[];
}

export interface McpGatewayTurnServers {
  /** The registry names this turn is offered, each served as `geniro_<name>`. */
  servers: readonly string[];
  /**
   * The CLI's own copies to switch off on this turn, by the name the CLI lists
   * them under: servers moved into Geniro whose Geniro copy is ready.
   */
  cliOff: readonly string[];
  /** Geniro servers that do not work through no choice of the user's, each once. */
  notes?: readonly McpGatewayTurnNote[];
  /** CLI copies on beside a working Geniro server at the same address: the agent gets both. */
  duplicates?: readonly string[];
  /** The same copies by the Geniro server they repeat, which the turn is told to use. */
  sameServers?: readonly McpGatewaySameServer[];
}

export interface McpGatewayProvider {
  forTurn(query: McpGatewayTurnQuery): Promise<McpGatewayTurnServers>;
  /** What a turn in this place would get, remembering nothing. */
  forPlace(query: McpGatewayPlaceQuery): Promise<McpGatewayTurnServers>;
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

  /** What a turn in this place would get, for a reader outside any turn. */
  async forPlace(query: McpGatewayPlaceQuery): Promise<McpGatewayTurnServers> {
    return this.provider === null ? NONE : this.provider.forPlace(query);
  }
}
