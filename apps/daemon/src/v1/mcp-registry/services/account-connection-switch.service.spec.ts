import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import { AccountConnections } from '../../agents/services/account-connections.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentMcpService } from '../../agents/services/agent-mcp.service';
import { AgentKind } from '../../runs/runs.types';
import type { McpRegistryChangedEvent } from '../mcp-registry.types';
import { AccountConnectionSwitchService } from './account-connection-switch.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';

describe('AccountConnectionSwitchService', () => {
  it('switches one off for every agent, keeps what each account is known to have, and tells every window', () => {
    const accounts = new AccountConnections(
      new AgentAdapterRegistry([new ClaudeAdapter()]),
      { file: join(tempDir('account-connections-'), 'off.json') },
    );
    const changes: McpRegistryChangedEvent[] = [];
    const events = new McpRegistryEventBus();
    events.allChanges().subscribe((change) => changes.push(change));
    const known = [
      { configDir: null, names: ['claude.ai Slack'] },
      { configDir: '/profiles/work', names: ['claude.ai Gmail'] },
    ];
    const service = new AccountConnectionSwitchService(
      accounts,
      {
        accountConnectionsByProfile: () => known,
      } as unknown as AgentMcpService,
      events,
    );

    service.set(AgentKind.Claude, 'claude.ai Gmail', true);

    expect(accounts.isOff(AgentKind.Claude, 'claude.ai Gmail')).toBe(true);
    expect(accounts.isOff(AgentKind.Claude, 'claude.ai Slack')).toBe(false);
    expect(accounts.remembered(AgentKind.Claude)).toMatchObject(known);
    expect(changes).toEqual([{ scope: null, reason: 'changed' }]);
  });
});
