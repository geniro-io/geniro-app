import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { AgentKind } from '../../runs/runs.types';
import { tempDir } from '../__tests__/temp-dir';
import { freshVocabularyStore } from '../adapters/__tests__/fresh-vocabulary-store';
import { ClaudeAdapter } from '../adapters/claude/claude.adapter';
import { CodexAdapter } from '../adapters/codex/codex.adapter';
import { GrokAdapter } from '../adapters/grok/grok.adapter';
import { AccountConnections } from './account-connections.service';
import { AgentAdapterRegistry } from './agent-adapter.registry';
import { McpGatewayDirectory } from './mcp-gateway-directory';

const adapters = new AgentAdapterRegistry([
  new ClaudeAdapter(),
  new CodexAdapter(),
  new GrokAdapter({ vocabularyStore: freshVocabularyStore() }),
]);

function store(file = join(tempDir('account-connections-'), 'off.json')) {
  return { file, accounts: new AccountConnections(adapters, { file }) };
}

const place = {
  projectId: null,
  configDir: null,
  cwd: '/proj',
  memberDisabled: [],
};
const turn = { ...place, runId: 'r', memberId: 'm', readOnly: false };

describe('AccountConnections', () => {
  it('keeps what is off for every agent across a restart, each agent app its own', () => {
    const { file, accounts } = store();
    accounts.set(AgentKind.Claude, 'claude.ai Gmail', true);
    accounts.set(AgentKind.Codex, 'codex_apps', true);

    const restarted = new AccountConnections(adapters, { file });

    expect(restarted.isOff(AgentKind.Claude, 'claude.ai Gmail')).toBe(true);
    expect(restarted.isOff(AgentKind.Claude, 'claude.ai Slack')).toBe(false);
    expect(restarted.isOff(AgentKind.Codex, 'codex_apps')).toBe(true);
    expect(restarted.offByAgent()).toEqual([
      { agent: 'claude', names: ['claude.ai Gmail'], allPrefix: null },
      { agent: 'codex', names: ['codex_apps'], allPrefix: null },
    ]);
    restarted.set(AgentKind.Claude, 'claude.ai Gmail', false);
    expect(
      new AccountConnections(adapters, { file }).off(AgentKind.Claude),
    ).toEqual({ all: false, names: [] });
  });

  it('stops every account connection with one switch, one connected later included, and no other server', () => {
    const { accounts } = store();
    accounts.set(AgentKind.Claude, 'claude.ai Gmail', true);
    accounts.set(AgentKind.Claude, null, true);

    expect(accounts.isOff(AgentKind.Claude, 'claude.ai Added Later')).toBe(
      true,
    );
    expect(accounts.isOff(AgentKind.Claude, 'codegraph')).toBe(false);
    accounts.set(AgentKind.Claude, null, false);
    expect(accounts.off(AgentKind.Claude)).toEqual({
      all: false,
      names: ['claude.ai Gmail'],
    });
  });

  it('refuses what it cannot keep off: a server that is not the account’s, and an agent app without a switch', () => {
    const { file, accounts } = store();

    expect(() => accounts.set(AgentKind.Claude, 'codegraph', true)).toThrow();
    expect(() => accounts.set(AgentKind.Grok, null, true)).toThrow();
    expect(existsSync(file)).toBe(false);
  });

  it('starts with everything on when its file cannot be read', () => {
    const { file } = store();
    writeFileSync(file, '{"version":1,"agents":');

    const accounts = new AccountConnections(adapters, { file });

    expect(accounts.off(AgentKind.Claude)).toEqual({ all: false, names: [] });
    accounts.set(AgentKind.Claude, null, true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      version: 1,
      agents: { claude: { all: true, names: [] } },
    });
  });
});

describe('McpGatewayDirectory — connections off for every agent', () => {
  it('switches them off on every turn, a read-only one and one with no registry included', async () => {
    const { accounts } = store();
    accounts.set(AgentKind.Claude, 'claude.ai Gmail', true);
    const directory = new McpGatewayDirectory(accounts);

    const claude = await directory.forTurn({
      ...turn,
      agent: AgentKind.Claude,
      readOnly: true,
    });
    const codex = await directory.forTurn({ ...turn, agent: AgentKind.Codex });

    expect(claude.cliOff).toEqual(['claude.ai Gmail']);
    expect(claude.accountConnectionsOff).toBeUndefined();
    expect(codex.cliOff).toEqual([]);
  });

  it('adds them to the copies the registry switches off, and no longer reports an off copy as running', async () => {
    const { accounts } = store();
    accounts.set(AgentKind.Claude, null, true);
    const directory = new McpGatewayDirectory(accounts);
    const answer = {
      servers: ['linear', 'notion'],
      cliOff: ['linear'],
      notes: [
        { server: 'jira', copy: 'claude.ai Jira', reason: 'not signed in' },
      ],
      duplicates: ['claude.ai Notion', 'notion'],
      sameServers: [
        { server: 'notion', copies: ['claude.ai Notion', 'notion'] },
        { server: 'linear', copies: ['claude.ai Linear'] },
      ],
    };
    directory.use({
      forTurn: () => Promise.resolve(answer),
      forPlace: () => Promise.resolve(answer),
    });

    const expected = {
      servers: ['linear', 'notion'],
      cliOff: ['linear'],
      accountConnectionsOff: true,
      notes: [{ server: 'jira', copy: null, reason: 'not signed in' }],
      duplicates: ['notion'],
      sameServers: [{ server: 'notion', copies: ['notion'] }],
    };
    expect(
      await directory.forTurn({ ...turn, agent: AgentKind.Claude }),
    ).toEqual(expected);
    expect(
      await directory.forPlace({ ...place, agent: AgentKind.Claude }),
    ).toEqual(expected);
  });
});
