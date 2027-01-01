import { Injectable } from '@nestjs/common';

import { AccountConnections } from '../../agents/services/account-connections.service';
import { AgentMcpService } from '../../agents/services/agent-mcp.service';
import type { AgentKind } from '../../runs/runs.types';
import { McpRegistryEventBus } from './mcp-registry-events.bus';

/**
 * Switches what an agent app's account brings off for every agent, or on
 * again. What every account is known to have is kept with the switch, since
 * nothing names a connection any more once all run without it.
 */
@Injectable()
export class AccountConnectionSwitchService {
  constructor(
    private readonly accounts: AccountConnections,
    private readonly listings: AgentMcpService,
    private readonly events: McpRegistryEventBus,
  ) {}

  set(agent: AgentKind, name: string | null, off: boolean): void {
    this.accounts.set(
      agent,
      name,
      off,
      this.listings.accountConnectionsByProfile(agent),
    );
    this.events.publish({ scope: null, reason: 'changed' });
  }
}
