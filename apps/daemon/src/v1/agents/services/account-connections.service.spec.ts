import {
  chmodSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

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
      {
        agent: 'claude',
        account: 'Claude',
        connectors: 'claude.ai connectors',
        prefix: 'claude.ai ',
        single: null,
        all: false,
        names: ['claude.ai Gmail'],
        unreadable: false,
      },
      {
        agent: 'codex',
        account: 'ChatGPT',
        connectors: 'Apps in ChatGPT',
        prefix: null,
        single: { name: 'codex_apps', label: 'Apps in ChatGPT' },
        all: false,
        names: ['codex_apps'],
        unreadable: false,
      },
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

  it('keeps every account connection off while its file cannot be read, and what it says once it can', () => {
    const { file, accounts } = store();
    accounts.set(AgentKind.Claude, 'claude.ai Gmail', true);
    const saved = readFileSync(file, 'utf8');
    writeFileSync(file, saved.slice(0, -10));

    const restarted = new AccountConnections(adapters, { file });

    expect(restarted.offByAgent().map(({ unreadable }) => unreadable)).toEqual([
      true,
      true,
    ]);
    expect(restarted.off(AgentKind.Claude).all).toBe(true);
    expect(restarted.isOff(AgentKind.Codex, 'codex_apps')).toBe(true);
    expect(restarted.isOff(AgentKind.Claude, 'codegraph')).toBe(false);

    writeFileSync(file, saved);
    expect(restarted.unreadable()).toBe(false);
    expect(restarted.off(AgentKind.Claude)).toEqual({
      all: false,
      names: ['claude.ai Gmail'],
    });
    expect(restarted.isOff(AgentKind.Codex, 'codex_apps')).toBe(false);
  });

  it('switches from everything off when its file cannot be read, and keeps that file aside', () => {
    const { file } = store();
    const broken = '{"version":1,"agents":';
    writeFileSync(file, broken);
    const accounts = new AccountConnections(adapters, { file });

    accounts.set(AgentKind.Codex, 'codex_apps', false);

    const restarted = new AccountConnections(adapters, { file });
    expect(restarted.unreadable()).toBe(false);
    expect(restarted.isOff(AgentKind.Codex, 'codex_apps')).toBe(false);
    expect(restarted.off(AgentKind.Claude).all).toBe(true);
    const aside = readdirSync(dirname(file)).filter((name) =>
      name.startsWith('off.json.unreadable-'),
    );
    expect(
      aside.map((name) => readFileSync(join(dirname(file), name), 'utf8')),
    ).toEqual([broken]);
  });

  it('changes nothing when the switch cannot be written, and says why', () => {
    const { file, accounts } = store();
    accounts.set(AgentKind.Claude, 'claude.ai Gmail', true);
    chmodSync(dirname(file), 0o500);
    onTestFinished(() => chmodSync(dirname(file), 0o700));

    let thrown: unknown;
    try {
      accounts.set(AgentKind.Claude, 'claude.ai Gmail', false);
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toMatchObject({ statusCode: 400, errorCode: 'EACCES' });
    expect(accounts.isOff(AgentKind.Claude, 'claude.ai Gmail')).toBe(true);
  });

  it('tells a turn prepared before a switch from one that leaves out what is off now', () => {
    const { accounts } = store();
    accounts.set(AgentKind.Claude, 'claude.ai Gmail', true);

    expect(accounts.leavesOut(AgentKind.Claude, {}, 'r')).toBe(false);
    expect(
      accounts.leavesOut(
        AgentKind.Claude,
        {
          mcpDisabled: ['claude.ai Gmail', 'codegraph'],
        },
        'r',
      ),
    ).toBe(true);
    accounts.set(AgentKind.Claude, null, true);
    expect(
      accounts.leavesOut(
        AgentKind.Claude,
        {
          mcpDisabled: ['claude.ai Gmail'],
        },
        'r',
      ),
    ).toBe(false);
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
