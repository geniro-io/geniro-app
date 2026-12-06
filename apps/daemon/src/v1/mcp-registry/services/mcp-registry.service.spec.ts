import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { EMPTY } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  type FakeKeychain,
  fakeKeychain,
} from '../../agents/__tests__/fake-keychain';
import { tempDir } from '../../agents/__tests__/temp-dir';
import type { AgentMcpServerSource } from '../../agents/adapters/adapter.types';
import type { AgentAdapter } from '../../agents/adapters/agent-adapter';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { ProjectEventBus } from '../../projects/services/project-events.bus';
import {
  McpServerFileSchema,
  type McpServerInput,
} from '../mcp-registry.types';
import { mcpServerFileText } from '../utils/mcp-server-file';
import { McpDiscoveryService } from './mcp-discovery.service';
import { McpRegistryService } from './mcp-registry.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import { McpServerStoreService } from './mcp-server-store.service';

interface FakeProject {
  id: string;
  name: string;
  folder: string;
  mcpRegistryDisabled: string | null;
}

interface Harness {
  service: McpRegistryService;
  discovery: McpDiscoveryService;
  store: McpServerStoreService;
  secrets: McpSecretsService;
  keychain: FakeKeychain;
  projects: Map<string, FakeProject>;
  /** What the fake Cursor reads back as its user servers; a test adds to it. */
  cursorSources: AgentMcpServerSource[];
}

/** The service over a real store and discovery, Claude read from `home`, and a fake Keychain. */
function harness(home: string, list: FakeProject[]): Harness {
  const projects = new Map(list.map((project) => [project.id, project]));
  const projectDao = {
    listAll: () => Promise.resolve([...projects.values()]),
    getById: (id: string) => Promise.resolve(projects.get(id) ?? null),
  } as unknown as ProjectDao;
  const em = {
    fork: () => em,
    flush: () => Promise.resolve(),
  } as unknown as EntityManager;
  const cursorSources: AgentMcpServerSource[] = [];
  const cursor = {
    readMcpServerSources: () =>
      Promise.resolve({ sources: cursorSources, unavailableReason: null }),
  } as unknown as AgentAdapter;
  const adapters = {
    all: () =>
      new Map<string, AgentAdapter>([
        ['claude', new ClaudeAdapter({ homeDir: home })],
        ['cursor-agent', cursor],
      ]),
  } as unknown as AgentAdapterRegistry;
  const settings = {
    read: () => null,
  } as unknown as AppSettingsSnapshotService;
  const store = new McpServerStoreService({
    root: tempDir('mcp-registry-root-'),
  });
  const keychain = fakeKeychain();
  const secrets = new McpSecretsService(keychain.run);
  const discovery = new McpDiscoveryService(
    adapters,
    projectDao,
    store,
    settings,
  );
  const service = new McpRegistryService(
    store,
    secrets,
    discovery,
    projectDao,
    em,
    new McpRegistryEventBus(),
    { allChanges: () => EMPTY } as unknown as ProjectEventBus,
  );
  return {
    service,
    discovery,
    store,
    secrets,
    keychain,
    projects,
    cursorSources,
  };
}

function writeClaudeConfig(home: string, config: unknown): string {
  const file = join(home, '.claude.json');
  writeFileSync(file, JSON.stringify(config, null, 2), 'utf8');
  return file;
}

async function keyOf(
  discovery: McpDiscoveryService,
  name: string,
): Promise<string> {
  const found = (await discovery.list()).servers.find((s) => s.name === name);
  if (found === undefined) {
    throw new Error(`no discovered server named ${name}`);
  }
  return found.key;
}

const NOTION: McpServerInput = {
  kind: 'remote',
  url: 'https://mcp.notion.com/mcp',
  transport: 'auto',
  auth: 'key',
  headers: {
    Authorization: { value: 'Bearer notion-secret-0123', secret: true },
    'X-Plain': { value: 'plain', secret: false },
  },
  enabled: true,
};

describe('McpRegistryService', () => {
  let home: string;

  beforeEach(() => {
    home = tempDir('mcp-registry-home-');
  });

  it('moves a CLI server into the registry and leaves the CLI config byte-identical', async () => {
    const configFile = writeClaudeConfig(home, {
      mcpServers: {
        linear: {
          type: 'http',
          url: 'https://mcp.linear.app/mcp',
          headers: { Authorization: 'Bearer lin_secret_0123456789' },
        },
      },
    });
    const before = readFileSync(configFile, 'utf8');
    const { service, discovery, store } = harness(home, []);

    const result = await service.move(
      [await keyOf(discovery, 'linear')],
      false,
    );

    expect(result).toEqual({ moved: ['global/linear'], skipped: [] });
    const text = readFileSync(
      join(store.root, 'global', 'linear.mcp.yaml'),
      'utf8',
    );
    expect(
      readFileSync(
        join(store.root, 'global', '.approved', 'linear.mcp.yaml'),
        'utf8',
      ),
    ).toBe(text);
    expect(text).toContain('movedFrom:');
    expect(text).toContain('secret: true');
    expect(text).not.toContain('lin_secret');
    expect(readFileSync(configFile, 'utf8')).toBe(before);
  });

  it('moves a folder server into the project whose folder it came from', async () => {
    const folder = tempDir('mcp-project-');
    writeClaudeConfig(home, {
      projects: {
        [folder]: {
          mcpServers: {
            db: {
              command: 'npx',
              args: ['-y', 'db-mcp'],
              env: { LOG_LEVEL: 'debug' },
            },
          },
        },
      },
    });
    const { service, discovery, store } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder, mcpRegistryDisabled: null },
    ]);

    expect(await service.move([await keyOf(discovery, 'db')], false)).toEqual({
      moved: ['project/p-1/db'],
      skipped: [],
    });
    expect(existsSync(join(store.root, 'projects', 'p-1', 'db.mcp.yaml'))).toBe(
      true,
    );
    expect(existsSync(join(store.root, 'global', 'db.mcp.yaml'))).toBe(false);
  });

  it('skips a folder server whose folder has no project, and moves it to the global list when asked', async () => {
    const folder = tempDir('mcp-loose-');
    writeClaudeConfig(home, {
      projects: {
        [folder]: {
          mcpServers: { notes: { command: 'node', args: ['notes.js'] } },
        },
      },
    });
    const { service, discovery } = harness(home, []);
    const key = await keyOf(discovery, 'notes');

    const refused = await service.move([key], false);
    expect(refused.moved).toEqual([]);
    expect(refused.skipped).toEqual([
      { key, reason: expect.stringContaining('no Geniro project') },
    ]);
    expect(await service.move([key], true)).toEqual({
      moved: ['global/notes'],
      skipped: [],
    });
  });

  it('copies the secret values of a moved server from its CLI config into the Keychain', async () => {
    writeClaudeConfig(home, {
      mcpServers: {
        linear: {
          type: 'http',
          url: 'https://mcp.linear.app/mcp',
          headers: { Authorization: 'Bearer lin_secret_0123456789' },
        },
      },
    });
    const { service, discovery, keychain } = harness(home, []);
    await service.move([await keyOf(discovery, 'linear')], false);

    const server = await service.copySecrets(null, 'linear');

    expect(server.secretsMissing).toEqual([]);
    const stored = keychain.items.get('geniro.mcp|global/linear') ?? '';
    expect(JSON.parse(Buffer.from(stored, 'base64').toString('utf8'))).toEqual({
      secrets: {
        env: {},
        headers: { Authorization: 'Bearer lin_secret_0123456789' },
      },
    });
  });

  it('refuses Copy key when the CLI config holds no value for the server', async () => {
    writeClaudeConfig(home, {
      mcpServers: {
        linear: {
          type: 'http',
          url: 'https://mcp.linear.app/mcp',
          headers: { Authorization: '${LINEAR_TOKEN}' },
        },
      },
    });
    const { service, discovery } = harness(home, []);
    await service.move([await keyOf(discovery, 'linear')], false);

    await expect(service.copySecrets(null, 'linear')).rejects.toMatchObject({
      errorCode: 'MCP_SECRETS_NOT_FOUND',
    });
  });

  it('copies only from the CLI config a server was moved from', async () => {
    writeClaudeConfig(home, {
      mcpServers: {
        linear: {
          type: 'http',
          url: 'https://mcp.linear.app/mcp',
          headers: { Authorization: '${LINEAR_TOKEN}' },
        },
      },
    });
    const { service, discovery, cursorSources } = harness(home, []);
    await service.move([await keyOf(discovery, 'linear')], false);
    cursorSources.push({
      scope: 'user',
      folder: null,
      name: 'linear',
      definition: {
        url: 'https://mcp.linear.app/mcp',
        headers: { Authorization: 'Bearer cursor-literal-0123' },
      },
      file: join(home, '.cursor', 'mcp.json'),
    });

    await expect(service.copySecrets(null, 'linear')).rejects.toMatchObject({
      errorCode: 'MCP_SECRETS_NOT_FOUND',
    });
  });

  it('adds a server approved as written, with its secret values in the Keychain only', async () => {
    const { service, store, keychain } = harness(home, []);

    const server = await service.add(null, 'notion', NOTION);

    expect(server.approval).toBe('approved');
    expect(server.secretNames.headers).toEqual(['Authorization']);
    const text = readFileSync(
      join(store.root, 'global', 'notion.mcp.yaml'),
      'utf8',
    );
    expect(text).toContain('secret: true');
    expect(text).not.toContain('notion-secret');
    expect(
      readFileSync(
        join(store.root, 'global', '.approved', 'notion.mcp.yaml'),
        'utf8',
      ),
    ).toBe(text);
    const stored = keychain.items.get('geniro.mcp|global/notion') ?? '';
    expect(JSON.parse(Buffer.from(stored, 'base64').toString('utf8'))).toEqual({
      secrets: {
        env: {},
        headers: { Authorization: 'Bearer notion-secret-0123' },
      },
    });
  });

  it('makes an edited server changed and not approved until it is approved again', async () => {
    const { service } = harness(home, []);
    const added = await service.add(null, 'notion', NOTION);

    const edited = await service.edit(null, 'notion', added.hash, {
      ...NOTION,
      headers: {
        Authorization: { value: null, secret: true },
        'X-Plain': { value: 'changed', secret: false },
      },
    });

    expect(edited.approval).toBe('changed');
    expect(edited.status).toBe('not_approved');
  });

  it('removes a server with its file and its Keychain item', async () => {
    const { service, store, keychain } = harness(home, []);
    await service.add(null, 'notion', NOTION);

    expect(await service.remove(null, 'notion')).toBe(true);

    expect(await store.files(null).get('notion')).toBeNull();
    expect(keychain.items.has('geniro.mcp|global/notion')).toBe(false);
  });

  it('reports a server as needs_sign_in, keys_missing or not_approved by what it lacks', async () => {
    const { service, store, secrets } = harness(home, []);
    await service.add(null, 'linear-oauth', {
      kind: 'remote',
      url: 'https://mcp.linear.app/mcp',
      transport: 'auto',
      auth: 'oauth',
      enabled: true,
    });
    await service.add(null, 'notion', NOTION);
    await secrets.delete('global/notion');
    await store.files(null).write(
      'plain',
      mcpServerFileText(
        McpServerFileSchema.parse({
          name: 'plain',
          kind: 'command',
          command: 'node',
        }),
      ),
      { approve: false },
    );

    const byName = new Map(
      (await service.list(null)).servers.map((s) => [s.name, s]),
    );

    expect(byName.get('linear-oauth')).toMatchObject({
      status: 'needs_sign_in',
      approval: 'approved',
    });
    expect(byName.get('notion')).toMatchObject({
      status: 'keys_missing',
      secretsMissing: ['Authorization'],
    });
    expect(byName.get('plain')).toMatchObject({
      status: 'not_approved',
      approval: 'unapproved',
    });
  });

  it('stores the names a project switches off on its own row, sorted and unique', async () => {
    const folder = tempDir('mcp-project-');
    const { service, projects } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder, mcpRegistryDisabled: null },
    ]);

    expect(
      await service.setProjectDisabled('p-1', ['notion', 'linear', 'notion']),
    ).toEqual(['linear', 'notion']);
    expect(projects.get('p-1')?.mcpRegistryDisabled).toBe(
      '["linear","notion"]',
    );
    expect((await service.list('p-1')).projectDisabled).toEqual([
      'linear',
      'notion',
    ]);

    await service.setProjectDisabled('p-1', []);
    expect(projects.get('p-1')?.mcpRegistryDisabled).toBeNull();
  });
});
