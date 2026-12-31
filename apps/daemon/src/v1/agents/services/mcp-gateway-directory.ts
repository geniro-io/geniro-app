import { Injectable, Optional } from '@nestjs/common';

import type { AgentKind } from '../../runs/runs.types';
import { AccountConnections } from './account-connections.service';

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
   * The CLI's own servers to switch off on this turn, by the name the CLI lists
   * them under: those moved into Geniro whose Geniro copy is ready, and the
   * account connections off for every agent.
   */
  cliOff: readonly string[];
  /** Every account connection is off for every agent (`AgentTurnInput.accountConnectionsOff`). */
  accountConnectionsOff?: boolean;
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
 * copies it runs without. With no registry registered, a turn gets none. What
 * is off for every agent (`AccountConnections`) is added to every answer, so
 * each path that starts a turn has it from the one place it already asks.
 */
@Injectable()
export class McpGatewayDirectory {
  private provider: McpGatewayProvider | null = null;

  constructor(@Optional() private readonly accounts?: AccountConnections) {}

  use(provider: McpGatewayProvider): void {
    this.provider = provider;
  }

  async forTurn(query: McpGatewayTurnQuery): Promise<McpGatewayTurnServers> {
    return this.withoutOff(
      query,
      this.provider === null ? NONE : await this.provider.forTurn(query),
    );
  }

  /** What a turn in this place would get, for a reader outside any turn. */
  async forPlace(query: McpGatewayPlaceQuery): Promise<McpGatewayTurnServers> {
    return this.withoutOff(
      query,
      this.provider === null ? NONE : await this.provider.forPlace(query),
    );
  }

  /** Whether the CLI's server is an account connection off for every agent. */
  isOffEverywhere(agent: AgentKind, name: string, runId?: string): boolean {
    return this.accounts?.isOff(agent, name, runId) ?? false;
  }

  private withoutOff(
    { agent, runId }: { agent: AgentKind; runId?: string },
    turn: McpGatewayTurnServers,
  ): McpGatewayTurnServers {
    const off =
      runId === undefined
        ? this.accounts?.off(agent)
        : this.accounts?.offFor(agent, runId);
    if (off === undefined || (!off.all && off.names.length === 0)) {
      return turn;
    }
    const on = (name: string): boolean =>
      !this.isOffEverywhere(agent, name, runId);
    return {
      ...turn,
      cliOff: [...new Set([...turn.cliOff, ...off.names])],
      ...(off.all ? { accountConnectionsOff: true } : {}),
      ...(turn.notes === undefined
        ? {}
        : {
            notes: turn.notes.map((note) =>
              note.copy === null || on(note.copy)
                ? note
                : { ...note, copy: null },
            ),
          }),
      ...(turn.duplicates === undefined
        ? {}
        : { duplicates: turn.duplicates.filter(on) }),
      ...(turn.sameServers === undefined
        ? {}
        : {
            sameServers: turn.sameServers
              .map((same) => ({ ...same, copies: same.copies.filter(on) }))
              .filter((same) => same.copies.length > 0),
          }),
    };
  }
}
