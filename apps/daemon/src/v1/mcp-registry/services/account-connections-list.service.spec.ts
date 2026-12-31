import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { freshVocabularyStore } from '../../agents/adapters/__tests__/fresh-vocabulary-store';
import type { AgentMcpServer } from '../../agents/adapters/adapter.types';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import { CodexAdapter } from '../../agents/adapters/codex/codex.adapter';
import { GrokAdapter } from '../../agents/adapters/grok/grok.adapter';
import { AccountConnections } from '../../agents/services/account-connections.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentMcpService } from '../../agents/services/agent-mcp.service';
import { AgentKind } from '../../runs/runs.types';
import type { McpRegistryChangedEvent } from '../mcp-registry.types';
import { AccountConnectionsListService } from './account-connections-list.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';

const row = (
  name: string,
  status: AgentMcpServer['status'] = 'connected',
): AgentMcpServer => ({
  name,
  target: null,
  transport: null,
  status,
  detail: null,
});

describe('AccountConnectionsListService', () => {
  let known: AgentMcpServer[];
  let read: boolean;
  let answered: ((reason: string | null) => void)[];
  let accounts: AccountConnections;
  let changes: McpRegistryChangedEvent[];
  let service: AccountConnectionsListService;

  beforeEach(() => {
    const bin = tempDir('account-connections-bin-');
    for (const name of ['claude', 'codex', 'grok']) {
      const file = join(bin, name);
      writeFileSync(file, '#!/bin/sh\n');
      chmodSync(file, 0o755);
    }
    vi.stubEnv('PATH', bin);
    known = [];
    read = true;
    answered = [];
    changes = [];
    const adapters = new AgentAdapterRegistry([
      new ClaudeAdapter(),
      new CodexAdapter(),
      new GrokAdapter({ vocabularyStore: freshVocabularyStore() }),
    ]);
    accounts = new AccountConnections(adapters, {
      file: join(tempDir('account-connections-'), 'off.json'),
    });
    const events = new McpRegistryEventBus();
    events.allChanges().subscribe((change) => changes.push(change));
    service = new AccountConnectionsListService(
      adapters,
      accounts,
      {
        list: () =>
          new Promise((resolve) => {
            answered.push((unavailableReason) =>
              resolve({ servers: [], pending: false, unavailableReason }),
            );
          }),
        knownAccountConnections: (agent: string) => ({
          connections: agent === 'claude' ? known : [],
          read,
        }),
        accountConnectionsByProfile: () => [
          { configDir: null, names: known.map(({ name }) => name) },
        ],
      } as unknown as AgentMcpService,
      events,
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('lists what each account brings, and names the agent app it can do nothing about, asking no agent app', () => {
    known = [row('claude.ai Slack', 'needs_auth'), row('claude.ai Gmail')];

    const { accounts: groups, notSwitchable } = service.list();

    expect(notSwitchable).toEqual(['Grok Build']);
    expect(
      groups.map((group) => [
        group.agent,
        group.single,
        group.connections.map(({ name, label, status }) => [
          name,
          label,
          status,
        ]),
      ]),
    ).toEqual([
      [
        'claude',
        false,
        [
          ['claude.ai Gmail', 'Gmail', 'connected'],
          ['claude.ai Slack', 'Slack', 'needs_auth'],
        ],
      ],
      ['codex', true, [['codex_apps', 'Apps in ChatGPT', 'unknown']]],
    ]);
    expect(answered).toEqual([]);
  });

  it('switches one off for every agent, keeps its row when nothing lists it, and tells every window', () => {
    known = [row('claude.ai Slack')];

    const after = service.set(AgentKind.Claude, 'claude.ai Gmail', true);

    expect(accounts.isOff(AgentKind.Claude, 'claude.ai Gmail')).toBe(true);
    expect(accounts.remembered(AgentKind.Claude)).toMatchObject([
      { configDir: null, names: ['claude.ai Slack'] },
    ]);
    expect(changes).toEqual([{ scope: null, reason: 'changed' }]);
    expect(
      after.accounts[0]!.connections.map(({ label, off }) => [label, off]),
    ).toEqual([
      ['Gmail', true],
      ['Slack', false],
    ]);
  });

  it('asks the agent app once on a press, says it is being asked until it answers, and why when it cannot', async () => {
    const claude = () => service.list().accounts[0]!;
    expect(service.list(true).accounts[0]!.pending).toBe(true);
    service.list(true);
    expect(answered).toHaveLength(1);

    answered[0]!('Claude Code is not signed in');
    await vi.waitFor(() => expect(claude().pending).toBe(false));

    expect(claude().unavailableReason).toBe('Claude Code is not signed in');
    service.list(true);
    expect(claude().unavailableReason).toBeNull();
  });
});
