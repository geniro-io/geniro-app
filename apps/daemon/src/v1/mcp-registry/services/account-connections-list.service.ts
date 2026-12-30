import { Injectable } from '@nestjs/common';

import type { AgentAdapter } from '../../agents/adapters/agent-adapter';
import { AccountConnections } from '../../agents/services/account-connections.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentMcpService } from '../../agents/services/agent-mcp.service';
import { resolveAgentBinary } from '../../agents/utils/agent-binary';
import { isExecutableOnPath } from '../../agents/utils/executable-on-path';
import type { AgentKind } from '../../runs/runs.types';
import type {
  AccountConnectionGroup,
  AccountConnectionsList,
} from '../mcp-registry.types';
import { McpRegistryEventBus } from './mcp-registry-events.bus';

/**
 * The Connections page's account groups: what each agent app's account brings,
 * and which of it is off for every agent. The rows are what Geniro already
 * knows, from the agents' own turns and earlier listings of every account,
 * joined with what is switched off. Asking the agent app starts the user's own
 * servers, so only a press (`refresh`) does it, and only for its default
 * account.
 */
@Injectable()
export class AccountConnectionsListService {
  private readonly asking = new Set<AgentKind>();
  private readonly failed = new Map<AgentKind, string>();

  constructor(
    private readonly adapters: AgentAdapterRegistry,
    private readonly accounts: AccountConnections,
    private readonly listings: AgentMcpService,
    private readonly events: McpRegistryEventBus,
  ) {}

  list(refresh = false): AccountConnectionsList {
    const groups = [...this.adapters.all()].flatMap(([agent, adapter]) =>
      this.group(agent, adapter, refresh),
    );
    return {
      unreadable: this.accounts.unreadable(),
      accounts: groups,
      notSwitchable: [...this.adapters.all()].flatMap(([agent, adapter]) => {
        const { mcp, identity } = adapter.getConfig();
        return mcp.listingUnavailableReason !== null &&
          mcp.turnToggleUnavailableReason !== null &&
          isExecutableOnPath(resolveAgentBinary(agent))
          ? [identity.displayName]
          : [];
      }),
    };
  }

  set(
    agent: AgentKind,
    name: string | null,
    off: boolean,
  ): AccountConnectionsList {
    this.accounts.set(
      agent,
      name,
      off,
      this.listings.accountConnectionsByProfile(agent),
    );
    this.events.publish({ scope: null, reason: 'changed' });
    return this.list();
  }

  private ask(agent: AgentKind): void {
    if (this.asking.has(agent)) {
      return;
    }
    this.asking.add(agent);
    this.failed.delete(agent);
    void this.listings
      .list(agent, null, { refresh: true, blocking: true })
      .then(
        ({ unavailableReason }) => unavailableReason,
        (err: unknown) => (err instanceof Error ? err.message : String(err)),
      )
      .then((reason) => {
        this.asking.delete(agent);
        if (reason !== null) {
          this.failed.set(agent, reason);
        }
      });
  }

  private group(
    agent: AgentKind,
    adapter: AgentAdapter,
    refresh: boolean,
  ): AccountConnectionGroup[] {
    const { accountConnections, accountConnectorPrefix } =
      adapter.getConfig().mcp;
    if (accountConnections === null) {
      return [];
    }
    const { single, account } = accountConnections;
    const off = this.accounts.off(agent);
    const installed = isExecutableOnPath(resolveAgentBinary(agent));
    if (!off.all && off.names.length === 0 && !installed) {
      return [];
    }
    if (refresh && installed && single === null) {
      this.ask(agent);
    }
    const known = this.listings.knownAccountConnections(agent);
    const unread = [...off.names, ...(single === null ? [] : [single.server])];
    const rows = new Map(
      [
        ...unread.map((name) => ({
          name,
          status: 'unknown' as const,
          detail: null,
        })),
        ...known.connections,
      ].map((row) => [row.name, row]),
    );
    return [
      {
        agent,
        account,
        single: single !== null,
        allOff: off.all,
        connections: [...rows.values()]
          .map(({ name, status, detail }) => ({
            name,
            label:
              single?.label ??
              name.slice(accountConnectorPrefix?.length ?? 0).trim(),
            off: off.names.includes(name),
            status,
            detail,
          }))
          .sort((a, b) => a.label.localeCompare(b.label)),
        read: known.read,
        pending: this.asking.has(agent),
        unavailableReason: this.failed.get(agent) ?? null,
      },
    ];
  }
}
