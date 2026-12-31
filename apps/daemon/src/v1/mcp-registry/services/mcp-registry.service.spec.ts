import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ConflictException, NotFoundException } from '@packages/common';
import {
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';

import type { RuntimeInfo } from '../../../auth/runtime';
import type * as environments from '../../../environments';
import {
  type FakeKeychain,
  fakeKeychain,
  keychainResult,
} from '../../agents/__tests__/fake-keychain';
import { tempDir } from '../../agents/__tests__/temp-dir';
import type { AgentMcpServerSource } from '../../agents/adapters/adapter.types';
import type { AgentAdapter } from '../../agents/adapters/agent-adapter';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import type { AccountConnections } from '../../agents/services/account-connections.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import type { KeychainCommandRunner } from '../../agents/utils/keychain-store';
import type { CliProfileDirs } from '../../app-settings/app-settings.types';
import type { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type { ProjectsService } from '../../projects/services/projects.service';
import { startFakeOAuthServer } from '../__tests__/fake-oauth-server';
import { startLoopbackMcpServer } from '../__tests__/loopback-mcp-server';
import { tempListsStore } from '../__tests__/mcp-registry-fixtures';
import {
  McpServerFileSchema,
  type McpServerInput,
} from '../mcp-registry.types';
import { mcpServerFileText } from '../utils/mcp-server-file';
import { callRegistryTool } from '../utils/mcp-task-call';
import { McpClientPool } from './mcp-client-pool.service';
import { McpDiscoveryService } from './mcp-discovery.service';
import { McpOAuthService } from './mcp-oauth.service';
import { McpRegistryService } from './mcp-registry.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import { McpServerProcesses } from './mcp-server-processes.service';
import { McpServerRuntime } from './mcp-server-runtime.service';
import { McpServerStoreService } from './mcp-server-store.service';

const stand = vi.hoisted(() => ({ trackers: null as string | null }));
vi.mock('../../../environments', async (importOriginal) => {
  const actual = await importOriginal<typeof environments>();
  return {
    ...actual,
    environment: {
      ...actual.environment,
      get standMode() {
        return stand.trackers !== null;
      },
      get standTrackers() {
        return stand.trackers;
      },
    },
  };
});

interface FakeProject {
  id: string;
  name: string;
  folder: string;
}

interface Harness {
  service: McpRegistryService;
  events: McpRegistryEventBus;
  discovery: McpDiscoveryService;
  store: McpServerStoreService;
  secrets: McpSecretsService;
  keychain: FakeKeychain;
  projects: Map<string, FakeProject>;
  projectBus: ProjectEventBus;
  /** What the fake Cursor reads back as its user servers; a test adds to it. */
  cursorSources: AgentMcpServerSource[];
  /** The runtime's checks, answered without a connection unless `reach` is set. */
  checks: MockInstance<McpServerRuntime['check']>;
  runtime: McpServerRuntime;
  oauth: McpOAuthService;
}

/**
 * The service over a real store and discovery, Claude read from `home`, and a
 * fake Keychain whose runner `wrap` may change.
 */
function harness(
  home: string,
  list: FakeProject[],
  wrap: (run: KeychainCommandRunner) => KeychainCommandRunner = (run) => run,
  { reach = false }: { reach?: boolean } = {},
): Harness {
  const projects = new Map(list.map((project) => [project.id, project]));
  const projectDao = {
    listAll: () => Promise.resolve([...projects.values()]),
    getById: (id: string) => Promise.resolve(projects.get(id) ?? null),
  } as unknown as ProjectDao;
  const disabled = new Map<string, string[]>();
  const projectsService = {
    get: (id: string) => {
      const project = projects.get(id);
      return project === undefined
        ? Promise.reject(
            new NotFoundException('PROJECT_NOT_FOUND', `No project ${id}`),
          )
        : Promise.resolve(project);
    },
    mcpRegistryDisabled: (id: string) =>
      Promise.resolve(disabled.get(id) ?? []),
    mcpRegistryPlaces: () =>
      Promise.resolve(
        [...projects.values()].map(({ id, name }) => ({
          id,
          name,
          disabled: disabled.get(id) ?? [],
        })),
      ),
    setMcpRegistryDisabled: (id: string, names: readonly string[]) => {
      const stored = [...names];
      disabled.set(id, stored);
      return Promise.resolve(stored);
    },
  } as unknown as ProjectsService;
  const projectBus = new ProjectEventBus();
  const cursorSources: AgentMcpServerSource[] = [];
  const cursor = {
    readMcpServerSources: () =>
      Promise.resolve({
        sources: cursorSources,
        unavailableReason: null,
        unreadable: [],
      }),
  } as unknown as AgentAdapter;
  const all = new Map<string, AgentAdapter>([
    ['claude', new ClaudeAdapter({ homeDir: home })],
    ['cursor-agent', cursor],
  ]);
  const adapters = {
    all: () => all,
    for: (kind: string) => all.get(kind),
  } as unknown as AgentAdapterRegistry;
  const settings = {
    read: () => null,
  } as unknown as AppSettingsSnapshotService;
  const store = new McpServerStoreService({
    root: tempDir('mcp-registry-root-'),
  });
  const keychain = fakeKeychain();
  const secrets = new McpSecretsService(wrap(keychain.run));
  const discovery = new McpDiscoveryService(
    adapters,
    projectDao,
    store,
    settings,
  );
  const events = new McpRegistryEventBus();
  const oauth = new McpOAuthService(store, secrets, events, {
    port: 47615,
  } as RuntimeInfo);
  const runtime = new McpServerRuntime(
    store,
    secrets,
    new McpClientPool(
      new McpServerProcesses(),
      { idleMinutes: 60 } as AgentSessionRegistry,
      { version: 'test' } as RuntimeInfo,
    ),
    projectsService,
    events,
    oauth,
    tempListsStore(),
  );
  runtime.onModuleInit();
  const checks = vi.spyOn(runtime, 'check');
  if (!reach) {
    checks.mockResolvedValue(undefined);
  }
  const service = new McpRegistryService(
    store,
    secrets,
    discovery,
    projectsService,
    events,
    projectBus,
    runtime,
    oauth,
    { offByAgent: () => [] } as unknown as AccountConnections,
  );
  return {
    service,
    events,
    discovery,
    store,
    secrets,
    keychain,
    projects,
    projectBus,
    cursorSources,
    checks,
    runtime,
    oauth,
  };
}

function writeClaudeConfig(home: string, config: unknown): string {
  const file = join(home, '.claude.json');
  writeFileSync(file, JSON.stringify(config, null, 2), 'utf8');
  return file;
}

/** The secret bundle an item of the fake Keychain holds, decoded. */
function bundleOf(keychain: FakeKeychain, id: string): unknown {
  const stored = keychain.items.get(`geniro.mcp|${id}`) ?? '';
  return JSON.parse(Buffer.from(stored, 'base64').toString('utf8'));
}

async function keyOf(
  discovery: McpDiscoveryService,
  name: string,
  profiles: CliProfileDirs = [],
): Promise<string> {
  const found = (await discovery.list(profiles)).servers.find(
    (s) => s.name === name,
  );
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

/** Move these candidates with their default (ticked) sources. */
function moveKeys(
  service: McpRegistryService,
  keys: readonly string[],
  toGlobal: boolean,
  profiles: CliProfileDirs,
) {
  return service.move(
    keys.map((key) => ({ key, ...(toGlobal ? { toGlobal } : {}) })),
    profiles,
  );
}

/** The ids of a candidate's sources not moved yet: what a user ticks by hand. */
async function openSourcesOf(
  discovery: McpDiscoveryService,
  key: string,
  profiles: CliProfileDirs,
): Promise<string[]> {
  const listed = (await discovery.list(profiles)).servers.find(
    (server) => server.key === key,
  );
  return (listed?.sources ?? [])
    .filter((source) => !source.moved)
    .map((source) => source.id);
}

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

    const result = await moveKeys(
      service,
      [await keyOf(discovery, 'linear')],
      false,
      [],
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
      { id: 'p-1', name: 'Alpha', folder },
    ]);

    expect(
      await moveKeys(service, [await keyOf(discovery, 'db')], false, []),
    ).toEqual({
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

    const refused = await moveKeys(service, [key], false, []);
    expect(refused.moved).toEqual([]);
    expect(refused.skipped).toEqual([
      { key, reason: expect.stringContaining('no Geniro project') },
    ]);
    expect(await moveKeys(service, [key], true, [])).toEqual({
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
    await moveKeys(service, [await keyOf(discovery, 'linear')], false, []);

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

  it('checks each server it moves, and a moved server once its keys are copied', async () => {
    writeClaudeConfig(home, {
      mcpServers: {
        linear: {
          type: 'http',
          url: 'https://mcp.linear.app/mcp',
          headers: { Authorization: 'Bearer lin_secret_0123456789' },
        },
      },
    });
    const { service, discovery, checks } = harness(home, []);

    await moveKeys(service, [await keyOf(discovery, 'linear')], false, []);
    expect(checks.mock.calls).toEqual([[null, 'linear']]);

    await service.copySecrets(null, 'linear');
    expect(checks.mock.calls).toEqual([
      [null, 'linear'],
      [null, 'linear'],
    ]);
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
    await moveKeys(service, [await keyOf(discovery, 'linear')], false, []);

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
    await moveKeys(service, [await keyOf(discovery, 'linear')], false, []);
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

  it('lists the sign-in return address a client registered by hand needs', async () => {
    const { service } = harness(home, []);

    expect((await service.list(null)).redirectUri).toBe(
      'http://127.0.0.1:47615/v1/mcp/oauth/callback',
    );
  });

  it('checks a server once it is added, so every client reads what it answered', async () => {
    const { service, checks } = harness(home, []);

    await service.add(null, 'notion', NOTION);

    expect(checks.mock.calls).toEqual([[null, 'notion']]);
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

  it('takes a removed server’s backups with it, so no old text of it stays on disk', async () => {
    const { service, store } = harness(home, []);
    const added = await service.add(null, 'notion', NOTION);
    await service.edit(null, 'notion', added.hash, {
      ...NOTION,
      headers: {
        Authorization: { value: null, secret: true },
        'X-Plain': { value: 'changed', secret: false },
      },
    });
    const backups = join(store.root, 'global', '.backups');
    const ofNotion = () =>
      existsSync(backups)
        ? readdirSync(backups).filter((name) => name.startsWith('notion.'))
        : [];
    expect(ofNotion().length).toBeGreaterThan(0);

    await service.remove(null, 'notion');

    expect(ofNotion()).toEqual([]);
  });

  it('removes a server with its file and its Keychain item', async () => {
    const { service, store, keychain } = harness(home, []);
    await service.add(null, 'notion', NOTION);

    expect(await service.remove(null, 'notion')).toBe(true);

    expect(await store.files(null).get('notion')).toBeNull();
    expect(keychain.items.has('geniro.mcp|global/notion')).toBe(false);
  });

  it('reports a server as needs_sign_in, keys_missing or not_approved by what it lacks', async () => {
    const { service, store, secrets, events } = harness(home, []);
    await service.add(null, 'linear-oauth', {
      kind: 'remote',
      url: 'https://mcp.linear.app/mcp',
      transport: 'auto',
      auth: 'oauth',
      enabled: true,
    });
    await service.add(null, 'notion', NOTION);
    await secrets.delete('global/notion');
    events.publish({ scope: 'global', reason: 'changed' });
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

  it('reads the profile a server was moved from, so its secrets are found there', async () => {
    const work = tempDir('mcp-profile-work-');
    writeFileSync(
      join(work, '.claude.json'),
      JSON.stringify({
        mcpServers: {
          linear: {
            type: 'http',
            url: 'https://mcp.linear.app/mcp',
            headers: { Authorization: 'Bearer work-secret-0123' },
          },
        },
      }),
    );
    const workProfile = [{ agentKind: 'claude' as const, dir: work }];
    const { service, discovery, keychain } = harness(home, []);
    await moveKeys(
      service,
      [await keyOf(discovery, 'linear', workProfile)],
      false,
      workProfile,
    );

    const server = await service.copySecrets(null, 'linear');

    expect(server.secretsMissing).toEqual([]);
    expect(bundleOf(keychain, 'global/linear')).toEqual({
      secrets: {
        env: {},
        headers: { Authorization: 'Bearer work-secret-0123' },
      },
    });
  });

  it('adds a profile’s copy of a server to the server already in the list, and keeps its approval', async () => {
    const work = tempDir('mcp-profile-work-');
    writeFileSync(
      join(work, '.claude.json'),
      JSON.stringify({
        mcpServers: {
          linear: { type: 'http', url: 'https://mcp.linear.app/mcp' },
        },
      }),
    );
    writeClaudeConfig(home, {
      mcpServers: {
        linear: { type: 'http', url: 'https://mcp.linear.app/mcp' },
      },
    });
    const workProfile = [{ agentKind: 'claude' as const, dir: work }];
    const { service, discovery, store } = harness(home, []);
    const key = await keyOf(discovery, 'linear');
    expect(await moveKeys(service, [key], false, [])).toEqual({
      moved: ['global/linear'],
      skipped: [],
    });

    const sources = await openSourcesOf(discovery, key, workProfile);
    expect(await service.move([{ key, sources }], workProfile)).toEqual({
      moved: ['global/linear'],
      skipped: [],
    });

    const stored = await store.files(null).get('linear');
    expect(stored?.state).toBe('approved');
    expect(stored?.value?.movedFrom).toEqual([
      {
        cli: 'claude',
        profile: null,
        scope: 'user',
        folder: null,
        name: 'linear',
        match: expect.stringMatching(/^[0-9a-f]{16}$/),
      },
      {
        cli: 'claude',
        profile: work,
        scope: 'user',
        folder: null,
        name: 'linear',
        match: expect.stringMatching(/^[0-9a-f]{16}$/),
      },
    ]);
  });

  it('skips a profile’s copy whose merge into the listed server is refused, and keeps moving the rest', async () => {
    const work = tempDir('mcp-profile-refused-');
    writeFileSync(
      join(work, '.claude.json'),
      JSON.stringify({
        mcpServers: {
          linear: { type: 'http', url: 'https://mcp.linear.app/mcp' },
        },
      }),
    );
    writeClaudeConfig(home, {
      mcpServers: {
        linear: { type: 'http', url: 'https://mcp.linear.app/mcp' },
      },
    });
    const workProfile = [{ agentKind: 'claude' as const, dir: work }];
    const { service, discovery, store } = harness(home, []);
    const key = await keyOf(discovery, 'linear');
    await moveKeys(service, [key], false, []);
    vi.spyOn(store.files(null), 'update').mockRejectedValueOnce(
      new ConflictException('MCP_SERVER_CHANGED', 'MCP server linear changed'),
    );

    const sources = await openSourcesOf(discovery, key, workProfile);
    expect(await service.move([{ key, sources }], workProfile)).toEqual({
      moved: [],
      skipped: [{ key, reason: 'MCP server linear changed' }],
    });
  });

  it('moves a found server whose name the list holds from another server, under a free name', async () => {
    writeClaudeConfig(home, {
      mcpServers: {
        linear: { type: 'http', url: 'https://mcp.linear.app/mcp' },
      },
    });
    const { service, discovery } = harness(home, []);
    await service.add(null, 'linear', {
      kind: 'remote',
      url: 'https://other.example.com/mcp',
      transport: 'auto',
      auth: 'oauth',
      enabled: true,
    });
    const key = await keyOf(discovery, 'linear-claude');

    expect(await moveKeys(service, [key], false, [])).toEqual({
      moved: ['global/linear-claude'],
      skipped: [],
    });
  });

  it('moves nothing when the global list already has one of the names, and names it', async () => {
    const folder = tempDir('mcp-project-taken-');
    const { service, store } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder },
    ]);
    await service.add('p-1', 'notion', NOTION);
    await service.add('p-1', 'linear', {
      kind: 'remote',
      url: 'https://mcp.linear.app/mcp',
      transport: 'auto',
      auth: 'none',
      enabled: true,
    });
    await service.add(null, 'linear', {
      kind: 'remote',
      url: 'https://other.example.com/mcp',
      transport: 'auto',
      auth: 'none',
      enabled: true,
    });

    await expect(service.moveProjectToGlobal('p-1')).rejects.toThrow(
      'Nothing was moved: the global list already has linear.',
    );
    expect(
      existsSync(join(store.root, 'projects', 'p-1', 'notion.mcp.yaml')),
    ).toBe(true);
    expect(existsSync(join(store.root, 'global', 'notion.mcp.yaml'))).toBe(
      false,
    );
  });

  it('moves the servers of a project to the global list with their Keychain items', async () => {
    const folder = tempDir('mcp-project-');
    const { service, store, keychain } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder },
    ]);
    await service.add('p-1', 'notion', NOTION);
    await service.add('p-1', 'linear', {
      kind: 'remote',
      url: 'https://mcp.linear.app/mcp',
      transport: 'auto',
      auth: 'none',
      enabled: true,
    });

    const result = await service.moveProjectToGlobal('p-1');
    expect([...result.moved].sort()).toEqual([
      'global/linear',
      'global/notion',
    ]);
    expect(result.skipped).toEqual([]);

    const globalText = readFileSync(
      join(store.root, 'global', 'notion.mcp.yaml'),
      'utf8',
    );
    expect(
      readFileSync(
        join(store.root, 'global', '.approved', 'notion.mcp.yaml'),
        'utf8',
      ),
    ).toBe(globalText);
    expect(
      existsSync(join(store.root, 'projects', 'p-1', 'notion.mcp.yaml')),
    ).toBe(false);
    expect(
      existsSync(join(store.root, 'projects', 'p-1', 'linear.mcp.yaml')),
    ).toBe(false);
    expect(bundleOf(keychain, 'global/notion')).toEqual({
      secrets: {
        env: {},
        headers: { Authorization: 'Bearer notion-secret-0123' },
      },
    });
    expect(keychain.items.has('geniro.mcp|project/p-1/notion')).toBe(false);
  });

  it('moves one global server into a project with its keys, sign-in and approval', async () => {
    const folder = tempDir('mcp-move-one-');
    const { service, store, secrets, keychain } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder },
    ]);
    await service.add(null, 'notion', NOTION);
    const before = await secrets.read('global/notion');
    await secrets.write('global/notion', {
      ...before,
      tokens: {
        accessToken: 'notion-access-0123',
        resource: 'https://mcp.notion.com/mcp',
      },
    });

    const moved = await service.moveServer(null, 'notion', 'p-1');

    expect(moved).toMatchObject({
      id: 'project/p-1/notion',
      scope: 'project',
      projectId: 'p-1',
      approval: 'approved',
    });
    expect(existsSync(join(store.root, 'global', 'notion.mcp.yaml'))).toBe(
      false,
    );
    expect(bundleOf(keychain, 'project/p-1/notion')).toEqual({
      secrets: {
        env: {},
        headers: { Authorization: 'Bearer notion-secret-0123' },
      },
      tokens: {
        accessToken: 'notion-access-0123',
        resource: 'https://mcp.notion.com/mcp',
      },
    });
    expect(keychain.items.has('geniro.mcp|global/notion')).toBe(false);
  });

  it('moves a project server to another project and back to the global list', async () => {
    const { service, store } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder: tempDir('mcp-move-a-') },
      { id: 'p-2', name: 'Beta', folder: tempDir('mcp-move-b-') },
    ]);
    await service.add('p-1', 'notion', NOTION);

    await service.moveServer('p-1', 'notion', 'p-2');
    expect(
      existsSync(join(store.root, 'projects', 'p-2', 'notion.mcp.yaml')),
    ).toBe(true);
    expect(
      existsSync(join(store.root, 'projects', 'p-1', 'notion.mcp.yaml')),
    ).toBe(false);

    const back = await service.moveServer('p-2', 'notion', null);
    expect(back.id).toBe('global/notion');
  });

  it('refuses a move into a project that already has the name, and writes nothing', async () => {
    const { service, store } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder: tempDir('mcp-move-taken-') },
    ]);
    await service.add(null, 'notion', NOTION);
    await service.add('p-1', 'notion', NOTION);

    await expect(service.moveServer(null, 'notion', 'p-1')).rejects.toThrow(
      'That project already has its own notion.',
    );
    expect(existsSync(join(store.root, 'global', 'notion.mcp.yaml'))).toBe(
      true,
    );
  });

  it('refuses a move into a project that does not exist, and a move to where it already is', async () => {
    const { service, store } = harness(home, []);
    await service.add(null, 'notion', NOTION);

    await expect(service.moveServer(null, 'notion', 'gone')).rejects.toThrow(
      'No project gone',
    );
    await expect(service.moveServer(null, 'notion', null)).rejects.toThrow(
      'notion is already there',
    );
    expect(existsSync(join(store.root, 'global', 'notion.mcp.yaml'))).toBe(
      true,
    );
  });

  it('gives a project its own server from a global one, keys only when asked and never a sign-in', async () => {
    const { service, store, secrets, keychain } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder: tempDir('mcp-own-a-') },
      { id: 'p-2', name: 'Beta', folder: tempDir('mcp-own-b-') },
    ]);
    await service.add(null, 'notion', NOTION);
    const before = await secrets.read('global/notion');
    await secrets.write('global/notion', {
      ...before,
      tokens: {
        accessToken: 'notion-access-0123',
        resource: 'https://mcp.notion.com/mcp',
      },
    });

    const own = await service.addToProject(null, 'notion', 'p-1', true);
    const bare = await service.addToProject(null, 'notion', 'p-2', false);

    expect(own).toMatchObject({
      id: 'project/p-1/notion',
      projectId: 'p-1',
      approval: 'approved',
    });
    const globalText = readFileSync(
      join(store.root, 'global', 'notion.mcp.yaml'),
      'utf8',
    );
    expect(
      readFileSync(
        join(store.root, 'projects', 'p-1', 'notion.mcp.yaml'),
        'utf8',
      ),
    ).toBe(globalText);
    expect(bundleOf(keychain, 'project/p-1/notion')).toEqual({
      secrets: {
        env: {},
        headers: { Authorization: 'Bearer notion-secret-0123' },
      },
    });
    expect(bundleOf(keychain, 'global/notion')).toMatchObject({
      tokens: { accessToken: 'notion-access-0123' },
    });
    expect(bare.id).toBe('project/p-2/notion');
    expect(keychain.items.has('geniro.mcp|project/p-2/notion')).toBe(false);
  });

  it('refuses to give a project a server it already has, or one from its own list', async () => {
    const { service, store } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder: tempDir('mcp-own-taken-') },
    ]);
    await service.add(null, 'notion', NOTION);
    await service.add('p-1', 'notion', NOTION);
    const ownText = readFileSync(
      join(store.root, 'projects', 'p-1', 'notion.mcp.yaml'),
      'utf8',
    );

    await expect(
      service.addToProject(null, 'notion', 'p-1', true),
    ).rejects.toThrow('That project already has its own notion.');
    await expect(
      service.addToProject('p-1', 'notion', 'p-1', false),
    ).rejects.toThrow('notion is already there');
    await expect(
      service.addToProject(null, 'notion', 'gone', false),
    ).rejects.toThrow('No project gone');
    expect(
      readFileSync(
        join(store.root, 'projects', 'p-1', 'notion.mcp.yaml'),
        'utf8',
      ),
    ).toBe(ownText);
  });

  it('lists what a server defines for the editor with its secret marked, never its value', async () => {
    const { service } = harness(home, []);
    await service.add(null, 'notion', NOTION);

    const [server] = (await service.list(null)).servers;

    expect(server?.definition).toEqual({
      kind: 'remote',
      url: NOTION.url,
      transport: 'auto',
      headers: { Authorization: { secret: true }, 'X-Plain': 'plain' },
      auth: NOTION.auth,
    });
    expect(JSON.stringify(server)).not.toContain('notion-secret-0123');
  });

  it('moves a found global server into the project picked for it, and leaves its CLI copies on when asked', async () => {
    writeClaudeConfig(home, {
      mcpServers: {
        linear: { type: 'http', url: 'https://mcp.linear.app/mcp' },
      },
    });
    const { service, discovery, store } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder: tempDir('mcp-move-pick-') },
    ]);
    const key = await keyOf(discovery, 'linear');

    expect(
      await service.move([{ key, projectId: 'p-1', keepCopiesOn: true }], []),
    ).toEqual({ moved: ['project/p-1/linear'], skipped: [] });

    const stored = await store.files('p-1').get('linear');
    expect(stored?.value?.movedFrom).toEqual([
      expect.objectContaining({ cli: 'claude', name: 'linear', on: true }),
    ]);
    expect(await store.files(null).get('linear')).toBeNull();
  });

  it('skips a found server picked for a project that no longer exists', async () => {
    writeClaudeConfig(home, {
      mcpServers: {
        linear: { type: 'http', url: 'https://mcp.linear.app/mcp' },
      },
    });
    const { service, discovery } = harness(home, []);
    const key = await keyOf(discovery, 'linear');

    expect(await service.move([{ key, projectId: 'gone' }], [])).toEqual({
      moved: [],
      skipped: [{ key, reason: 'That project no longer exists' }],
    });
  });

  it('moves nothing when the Keychain read of one server fails as a project moves to the global list', async () => {
    const folder = tempDir('mcp-project-read-');
    let keychainLocked = false;
    const failingRead =
      (run: KeychainCommandRunner): KeychainCommandRunner =>
      (call) =>
        keychainLocked &&
        call.args[0] === 'find-generic-password' &&
        call.args[call.args.indexOf('-a') + 1] === 'project/p-1/notion'
          ? Promise.reject(new Error('the login keychain is locked'))
          : run(call);
    const { service, store, keychain } = harness(
      home,
      [{ id: 'p-1', name: 'Alpha', folder }],
      failingRead,
    );
    await service.add('p-1', 'notion', NOTION);
    await service.add('p-1', 'linear', {
      kind: 'remote',
      url: 'https://mcp.linear.app/mcp',
      transport: 'auto',
      auth: 'none',
      enabled: true,
    });
    keychainLocked = true;

    await expect(service.moveProjectToGlobal('p-1')).rejects.toThrow(
      'Nothing was moved: the keys of notion could not be read from the Keychain (the login keychain is locked).',
    );
    expect(
      existsSync(join(store.root, 'projects', 'p-1', 'notion.mcp.yaml')),
    ).toBe(true);
    expect(existsSync(join(store.root, 'global', 'notion.mcp.yaml'))).toBe(
      false,
    );
    expect(keychain.items.has('geniro.mcp|project/p-1/notion')).toBe(true);
    expect(existsSync(join(store.root, 'global', 'linear.mcp.yaml'))).toBe(
      false,
    );
    expect(
      existsSync(join(store.root, 'projects', 'p-1', 'linear.mcp.yaml')),
    ).toBe(true);
  });

  it('check() has the runtime reach the server, and answers the row the runtime states', async () => {
    const server = await startLoopbackMcpServer({
      tools: ['echo', 'add', 'ping'],
    });
    try {
      const { service } = harness(home, [], undefined, { reach: true });
      await service.add(null, 'loopback', {
        kind: 'remote',
        url: server.url,
        transport: 'streamable-http',
        auth: 'none',
        enabled: true,
      });

      expect(await service.check(null, 'loopback')).toMatchObject({
        name: 'loopback',
        status: 'ready',
        offered: true,
        toolCount: 3,
      });
      await expect(service.check(null, 'ghost')).rejects.toMatchObject({
        errorCode: 'MCP_SERVER_NOT_FOUND',
      });
    } finally {
      await server.close();
    }
  });

  it('check() is the user’s press only when the caller says so: an agent’s or a sign-in’s joins a check under way', async () => {
    const { service, checks } = harness(home, []);
    await service.add(null, 'loopback', {
      kind: 'remote',
      url: 'http://127.0.0.1:1/mcp',
      transport: 'streamable-http',
      auth: 'none',
      enabled: true,
    });
    checks.mockClear();

    await service.check(null, 'loopback');
    await service.check(null, 'loopback', { press: true });
    await service.checkAfterSignIn(null, 'loopback');

    expect(checks.mock.calls.map(([, , , options]) => options?.press)).toEqual([
      undefined,
      true,
      undefined,
    ]);
  });

  it('says on a row that a check of it is under way, and no longer once it has ended', async () => {
    const server = await startLoopbackMcpServer({
      tools: ['echo'],
      delayMs: 100,
    });
    try {
      const { service } = harness(home, [], undefined, { reach: true });

      const added = await service.add(null, 'loopback', {
        kind: 'remote',
        url: server.url,
        transport: 'streamable-http',
        auth: 'none',
        enabled: true,
      });

      expect(added).toMatchObject({ status: 'not_checked', checking: true });
      expect(await service.check(null, 'loopback')).toMatchObject({
        status: 'ready',
        checking: false,
      });
    } finally {
      await server.close();
    }
  });

  it('replaces a refused key, keeps the file approved, and checks the server with the new one', async () => {
    const server = await startLoopbackMcpServer({
      tools: ['echo'],
      key: 'right-key-0123',
    });
    try {
      const { service, keychain } = harness(home, [], undefined, {
        reach: true,
      });
      const added = await service.add(null, 'keyed', {
        kind: 'remote',
        url: server.url,
        transport: 'streamable-http',
        auth: 'key',
        headers: {
          Authorization: { value: 'Bearer wrong-key-0123', secret: true },
        },
        enabled: true,
      });
      expect(await service.check(null, 'keyed')).toMatchObject({
        status: 'needs_sign_in',
      });

      const replaced = await service.setSecrets(null, 'keyed', {
        headers: { Authorization: 'Bearer right-key-0123' },
      });

      expect(replaced).toMatchObject({
        status: 'ready',
        toolCount: 1,
        approval: 'approved',
        hash: added.hash,
      });
      expect(bundleOf(keychain, 'global/keyed')).toEqual({
        secrets: {
          env: {},
          headers: { Authorization: 'Bearer right-key-0123' },
        },
      });
    } finally {
      await server.close();
    }
  });

  it('sets a missing key and checks the server once', async () => {
    const { service, secrets, checks } = harness(home, []);
    await service.add(null, 'notion', NOTION);
    await secrets.delete('global/notion');
    checks.mockClear();

    const server = await service.setSecrets(null, 'notion', {
      headers: { Authorization: 'Bearer notion-new-0123' },
    });

    expect(server.secretsMissing).toEqual([]);
    expect(checks.mock.calls).toEqual([[null, 'notion']]);
  });

  it('refuses a key the server file does not name, and a press with no value', async () => {
    const { service, keychain } = harness(home, []);
    await service.add(null, 'notion', NOTION);
    const before = keychain.items.get('geniro.mcp|global/notion');

    await expect(
      service.setSecrets(null, 'notion', { headers: { 'X-Plain': 'x' } }),
    ).rejects.toMatchObject({ errorCode: 'MCP_SECRET_UNKNOWN' });
    await expect(
      service.setSecrets(null, 'notion', { env: { TOKEN: 'x' } }),
    ).rejects.toMatchObject({ errorCode: 'MCP_SECRET_UNKNOWN' });
    await expect(service.setSecrets(null, 'notion', {})).rejects.toMatchObject({
      errorCode: 'MCP_SECRETS_EMPTY',
    });
    expect(keychain.items.get('geniro.mcp|global/notion')).toBe(before);
  });

  it('hands the names a project switches off to ProjectsService, and lists them back from it', async () => {
    const folder = tempDir('mcp-project-');
    const { service } = harness(home, [{ id: 'p-1', name: 'Alpha', folder }]);

    expect(
      await service.setProjectDisabled('p-1', ['linear', 'notion']),
    ).toEqual(['linear', 'notion']);
    expect((await service.list('p-1')).projectDisabled).toEqual([
      'linear',
      'notion',
    ]);
    await expect(service.list('p-missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('answers every place at once, says which servers agents are given, and never a key', async () => {
    const { service, store, secrets, events, runtime } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder: tempDir('mcp-project-') },
      { id: 'p-2', name: 'Beta', folder: tempDir('mcp-project-') },
    ]);
    const command: McpServerInput = {
      kind: 'command',
      command: 'node',
      auth: 'none',
      enabled: true,
    };
    await service.add(null, 'keyed', NOTION);
    await service.add(null, 'keyless', NOTION);
    await secrets.delete('global/keyless');
    events.publish({ scope: 'global', reason: 'changed' });
    await service.add('p-1', 'signed-out', {
      kind: 'remote',
      url: 'https://mcp.linear.app/mcp',
      transport: 'auto',
      auth: 'oauth',
      enabled: true,
    });
    await service.add('p-1', 'off', { ...command, enabled: false });
    await service.add('p-2', 'keyed', {
      ...command,
      env: { ROOT: { value: '${MCP_OVERVIEW_UNSET}', secret: false } },
    });
    await store
      .files('p-2')
      .write(
        'unread',
        mcpServerFileText(
          McpServerFileSchema.parse({ name: 'unread', ...command }),
        ),
        { approve: false },
      );
    writeFileSync(
      join(store.root, 'projects', 'p-2', 'broken.mcp.yaml'),
      'kind: [',
    );
    await service.setProjectDisabled('p-2', ['keyless']);
    const connect = vi.spyOn(runtime, 'use');

    const overview = await service.overview();

    expect(
      overview.servers.map(({ id, status, offered }) => [id, status, offered]),
    ).toEqual(
      expect.arrayContaining([
        ['global/keyed', 'not_checked', true],
        ['global/keyless', 'keys_missing', false],
        ['project/p-1/signed-out', 'needs_sign_in', false],
        ['project/p-1/off', 'disabled', false],
        ['project/p-2/keyed', 'failed', true],
        ['project/p-2/unread', 'not_approved', false],
        ['project/p-2/broken', 'invalid', false],
      ]),
    );
    expect(overview.servers).toHaveLength(7);
    expect(overview.projects).toEqual([
      { id: 'p-1', name: 'Alpha', disabled: [] },
      { id: 'p-2', name: 'Beta', disabled: ['keyless'] },
    ]);
    expect(JSON.stringify(overview)).not.toContain('notion-secret-0123');
    expect(connect).not.toHaveBeenCalled();
  });

  it('leaves out a project deleted while the places are read', async () => {
    const { service, store, projects } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder: tempDir('mcp-project-') },
      { id: 'p-2', name: 'Beta', folder: tempDir('mcp-project-') },
    ]);
    await service.add('p-1', 'notion', NOTION);
    await service.add('p-2', 'notion', NOTION);
    const files = store.files.bind(store);
    vi.spyOn(store, 'files').mockImplementation((projectId) => {
      projects.delete('p-1');
      return files(projectId);
    });

    const overview = await service.overview();

    expect(overview.projects.map((project) => project.id)).toEqual(['p-2']);
    expect(overview.servers.map((server) => server.id)).toEqual([
      'project/p-2/notion',
    ]);
  });

  it('skips a server whose command line holds a key, and copies nothing', async () => {
    writeClaudeConfig(home, {
      mcpServers: {
        tool: { command: 'npx', args: ['tool-mcp', '--token=abc'] },
      },
    });
    const { service, discovery, store } = harness(home, []);
    const key = await keyOf(discovery, 'tool');

    expect(await moveKeys(service, [key], false, [])).toEqual({
      moved: [],
      skipped: [{ key, reason: expect.stringContaining('key') }],
    });
    expect(await store.files(null).get('tool')).toBeNull();
  });

  it('skips a server whose file does not validate, and moves the others in the same call', async () => {
    writeClaudeConfig(home, {
      mcpServers: {
        broken: {
          command: 'node',
          args: ['broken.js'],
          env: { 'my-var': 'plain-value' },
        },
        linear: { type: 'http', url: 'https://mcp.linear.app/mcp' },
      },
    });
    const { service, discovery, store } = harness(home, []);
    const brokenKey = await keyOf(discovery, 'broken');

    const result = await moveKeys(
      service,
      [brokenKey, await keyOf(discovery, 'linear')],
      false,
      [],
    );

    expect(result.moved).toEqual(['global/linear']);
    expect(result.skipped).toEqual([
      { key: brokenKey, reason: expect.stringMatching(/\S/) },
    ]);
    expect(await store.files(null).get('broken')).toBeNull();
  });

  it('rolls an Add back when the Keychain write fails: no file and no approved copy', async () => {
    const { service, store } = harness(
      home,
      [],
      (run) => (call) =>
        call.stdin?.includes('add-generic-password') === true
          ? Promise.resolve(keychainResult({ code: 1, stderr: 'locked' }))
          : run(call),
    );

    await expect(service.add(null, 'notion', NOTION)).rejects.toThrow();

    expect(existsSync(join(store.root, 'global', 'notion.mcp.yaml'))).toBe(
      false,
    );
    expect(
      existsSync(join(store.root, 'global', '.approved', 'notion.mcp.yaml')),
    ).toBe(false);
  });

  it('drops the Keychain value of a secret an edit removes, and the item once no secret is left', async () => {
    const { service, keychain } = harness(home, []);
    const added = await service.add(null, 'notion', {
      ...NOTION,
      headers: {
        Authorization: { value: 'Bearer notion-secret-0123', secret: true },
        'X-Api-Key': { value: 'key-live-9876', secret: true },
      },
    });

    const edited = await service.edit(null, 'notion', added.hash, {
      ...NOTION,
      headers: { Authorization: { value: null, secret: true } },
    });

    expect(bundleOf(keychain, 'global/notion')).toEqual({
      secrets: {
        env: {},
        headers: { Authorization: 'Bearer notion-secret-0123' },
      },
    });

    await service.edit(null, 'notion', edited.hash, {
      ...NOTION,
      headers: { 'X-Plain': { value: 'plain', secret: false } },
    });

    expect(keychain.items.has('geniro.mcp|global/notion')).toBe(false);
  });

  it('carries the Keychain value of a secret an edit renames, and keeps nothing under the old name', async () => {
    const { service, keychain } = harness(home, []);
    const added = await service.add(null, 'acme', {
      kind: 'command',
      command: 'npx',
      env: {
        API_KEY: { value: 'acme-secret-0123', secret: true },
        OTHER_KEY: { value: 'other-secret-4567', secret: true },
      },
      auth: 'none',
    });

    const edited = await service.edit(null, 'acme', added.hash, {
      kind: 'command',
      command: 'npx',
      env: {
        ACME_API_KEY: { value: null, secret: true, storedAs: 'API_KEY' },
        OTHER_KEY: { value: null, secret: true },
      },
      auth: 'none',
    });

    expect(bundleOf(keychain, 'global/acme')).toEqual({
      secrets: {
        env: {
          ACME_API_KEY: 'acme-secret-0123',
          OTHER_KEY: 'other-secret-4567',
        },
        headers: {},
      },
    });
    const approved = await service.approve(null, 'acme', edited.hash);
    expect(approved.secretsMissing).toEqual([]);
  });

  describe('a rename that is refused half-way', () => {
    const acme = (env: McpServerInput['env']): McpServerInput => ({
      kind: 'command',
      command: 'npx',
      env,
      auth: 'none',
    });
    const RENAMED = acme({
      ACME_API_KEY: { value: null, secret: true, storedAs: 'API_KEY' },
    });
    const HELD = {
      secrets: { env: { API_KEY: 'acme-secret-0123' }, headers: {} },
    };

    it('changes nothing when the Keychain refuses, and the same save works once it answers', async () => {
      let locked = false;
      const { service, keychain, events, checks } = harness(
        home,
        [],
        (run) => (call) =>
          locked && call.stdin?.includes('add-generic-password') === true
            ? Promise.resolve(keychainResult({ code: 1, stderr: 'locked' }))
            : run(call),
      );
      const added = await service.add(
        null,
        'acme',
        acme({ API_KEY: { value: 'acme-secret-0123', secret: true } }),
      );
      checks.mockClear();
      const changes = vi.spyOn(events, 'publish');

      locked = true;
      await expect(
        service.edit(null, 'acme', added.hash, RENAMED),
      ).rejects.toThrow();

      expect(await service.get(null, 'acme')).toMatchObject({
        text: added.text,
        approval: 'approved',
        secretsMissing: [],
      });
      expect(bundleOf(keychain, 'global/acme')).toEqual(HELD);
      expect(changes).not.toHaveBeenCalled();

      locked = false;
      const edited = await service.edit(null, 'acme', added.hash, RENAMED);
      const approved = await service.approve(null, 'acme', edited.hash);

      expect(approved.secretNames.env).toEqual(['ACME_API_KEY']);
      expect(approved.secretsMissing).toEqual([]);
      expect(bundleOf(keychain, 'global/acme')).toEqual({
        secrets: { env: { ACME_API_KEY: 'acme-secret-0123' }, headers: {} },
      });
    });

    it('puts the key back under its name when the file cannot be written', async () => {
      const { service, keychain, store } = harness(home, []);
      const added = await service.add(
        null,
        'acme',
        acme({ API_KEY: { value: 'acme-secret-0123', secret: true } }),
      );
      const folder = join(store.root, 'global');
      mkdirSync(join(folder, '.backups'), { recursive: true });
      chmodSync(folder, 0o500);
      try {
        await expect(
          service.edit(null, 'acme', added.hash, RENAMED),
        ).rejects.toThrow();
      } finally {
        chmodSync(folder, 0o700);
      }

      expect((await service.get(null, 'acme')).text).toBe(added.text);
      expect(bundleOf(keychain, 'global/acme')).toEqual(HELD);
      await expect(
        service.edit(null, 'acme', added.hash, RENAMED),
      ).resolves.toMatchObject({ approval: 'changed' });
    });

    it('never touches the Keychain for an edit of a version that has moved on', async () => {
      const { service, keychain } = harness(home, []);
      await service.add(
        null,
        'acme',
        acme({ API_KEY: { value: 'acme-secret-0123', secret: true } }),
      );

      await expect(
        service.edit(null, 'acme', 'stale-hash', RENAMED),
      ).rejects.toMatchObject({ errorCode: 'MCP_SERVER_CHANGED' });
      expect(bundleOf(keychain, 'global/acme')).toEqual(HELD);
    });
  });

  it('switches off two CLI copies asked for at the same moment, and keeps both', async () => {
    const { service, cursorSources } = harness(home, []);
    const definition = { url: 'https://mcp.notion.example/mcp' };
    writeFileSync(
      join(home, '.claude.json'),
      JSON.stringify({ mcpServers: { notion: definition } }),
    );
    cursorSources.push({
      scope: 'user',
      folder: null,
      name: 'notion',
      definition,
      file: null,
    });
    await service.add(null, 'notion', NOTION);
    const copy = (cli: 'claude' | 'cursor-agent') => ({
      cli,
      profile: null,
      scope: 'user' as const,
      name: 'notion',
    });

    await Promise.all([
      service.setCopy(null, 'notion', copy('claude'), false),
      service.setCopy(null, 'notion', copy('cursor-agent'), false),
    ]);

    const stored = await service.get(null, 'notion');
    expect(stored.movedFrom.map((from) => from.cli).sort()).toEqual([
      'claude',
      'cursor-agent',
    ]);
    expect(stored.approval).toBe('approved');
  });

  it('ties no server to itself that the CLI’s own settings do not define', async () => {
    const { service } = harness(home, []);
    await service.add(null, 'notion', NOTION);
    const tie = (name: string) =>
      service.setCopy(
        null,
        'notion',
        { cli: 'claude', profile: null, scope: 'user', name },
        false,
      );

    await expect(tie('github')).rejects.toMatchObject({
      errorCode: 'MCP_COPY_NOT_FOUND',
    });
    expect((await service.get(null, 'notion')).movedFrom).toEqual([]);

    writeFileSync(
      join(home, '.claude.json'),
      JSON.stringify({ mcpServers: { github: { url: 'https://gh.example' } } }),
    );
    expect((await tie('github')).movedFrom).toMatchObject([
      { cli: 'claude', scope: 'user', name: 'github' },
    ]);
  });

  it('refuses an edit or an approval made on a copy that has moved on', async () => {
    const { service } = harness(home, []);
    await service.add(null, 'notion', NOTION);

    await expect(
      service.edit(null, 'notion', 'stale-hash', NOTION),
    ).rejects.toMatchObject({ errorCode: 'MCP_SERVER_CHANGED' });
    await expect(
      service.approve(null, 'notion', 'stale-hash'),
    ).rejects.toMatchObject({ errorCode: 'MCP_SERVER_CHANGED' });
  });

  it('drops a removed project’s servers and their Keychain items, and nothing while the project exists', async () => {
    const folder = tempDir('mcp-project-');
    const { service, store, keychain, projects, projectBus } = harness(home, [
      { id: 'p-1', name: 'Alpha', folder },
    ]);
    service.onModuleInit();
    try {
      await service.add('p-1', 'notion', NOTION);

      projectBus.publish({ projectId: 'p-1' });
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      expect(
        existsSync(join(store.root, 'projects', 'p-1', 'notion.mcp.yaml')),
      ).toBe(true);

      projects.delete('p-1');
      projectBus.publish({ projectId: 'p-1' });
      await vi.waitFor(() =>
        expect(existsSync(join(store.root, 'projects', 'p-1'))).toBe(false),
      );
      expect(keychain.items.has('geniro.mcp|project/p-1/notion')).toBe(false);
    } finally {
      service.onModuleDestroy();
    }
  });
});

describe('McpRegistryService — a server switched off under an open task', () => {
  async function openTask() {
    const server = await startLoopbackMcpServer({
      tools: ['report'],
      tasks: { endsAtPoll: 1_000, pollIntervalMs: 500 },
    });
    const harnessed = harness(tempDir('mcp-registry-home-'), [], undefined, {
      reach: true,
    });
    const input: McpServerInput = {
      kind: 'remote',
      url: server.url,
      auth: 'none',
    };
    const added = await harnessed.service.add(null, 'tasks', input);
    await harnessed.service.check(null, 'tasks');
    const launch = await harnessed.runtime.launch(null, 'tasks', tmpdir());
    const call = harnessed.runtime
      .use(launch, (client) =>
        callRegistryTool(client, { name: 'report', arguments: {} }),
      )
      .then(
        () => 'ended',
        () => 'ended',
      );
    await expect.poll(() => server.taskRequests().length).toBeGreaterThan(0);
    return { ...harnessed, server, input, added, call };
  }

  type OpenTask = Awaited<ReturnType<typeof openTask>>;

  it.each([
    [
      'its switch',
      ({ service }: OpenTask) => service.setEnabled(null, 'tasks', false),
    ],
    [
      'an edit that turns it off',
      ({ service, input, added }: OpenTask) =>
        service.edit(null, 'tasks', added.hash, { ...input, enabled: false }),
    ],
  ])(
    'cancels the task and refuses new calls once %s is used',
    async (_, switchOff) => {
      const task = await openTask();

      await switchOff(task);

      await expect(task.call).resolves.toBe('ended');
      expect(task.server.taskRequests().at(-1)).toBe('tasks/cancel task-1');
      await expect(
        task.runtime.launch(null, 'tasks', tmpdir()),
      ).rejects.toThrow('tasks is not ready: disabled');
      await task.server.close();
    },
  );

  it('reads as reached once switched back on: the interrupted call is not held against it', async () => {
    const task = await openTask();
    await task.service.setEnabled(null, 'tasks', false);
    await task.call;

    const on = await task.service.setEnabled(null, 'tasks', true);

    expect(on).toMatchObject({ status: 'ready', hash: task.added.hash });
    await task.server.close();
  });
});

describe('connecting an issue tracker', () => {
  it('adds the tracker once for every agent, asking for the narrow rights alone', async () => {
    const h = harness(tempDir('mcp-home-'), []);

    const pressed = await Promise.all([
      h.service.connectTracker('jira'),
      h.service.connectTracker('jira'),
    ]);

    expect(pressed).toEqual([{ name: 'jira' }, { name: 'jira' }]);
    const stored = await h.store.files(null).list();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      state: 'approved',
      value: {
        url: 'https://mcp.atlassian.com/v2/mcp',
        auth: 'oauth',
        oauth: {
          scopes: [
            'read:me',
            'read:account',
            'offline_access',
            'read:jira:agent-interface',
            'write:jira:agent-interface',
            'search:jira:agent-interface',
          ],
        },
      },
    });
    const { trackers, servers } = await h.service.overview();
    expect(trackers).toEqual([
      { kind: 'linear', title: 'Linear', added: false },
      { kind: 'jira', title: 'Jira', added: true },
    ]);
    expect(servers).toMatchObject([
      { name: 'jira', status: 'needs_sign_in', tracker: 'jira' },
    ]);
  });

  it('sends the tracker’s narrow rights in the sign-in address, whatever the server offers', async () => {
    const fake = await startFakeOAuthServer({
      resourceScopes: ['read', 'write', 'admin', 'delete'],
    });
    stand.trackers = JSON.stringify({ linear: fake.mcpUrl });
    try {
      const h = harness(tempDir('mcp-home-'), []);
      const { name } = await h.service.connectTracker('linear');

      const { authorizeUrl } = await h.oauth.start(null, name);

      expect(new URL(authorizeUrl ?? '').searchParams.get('scope')).toBe(
        'read write',
      );
    } finally {
      stand.trackers = null;
      await fake.close();
    }
  });

  it('asks Jira’s sign-in for the narrow rights alone, and a cancelled one leaves the tracker added and not signed in', async () => {
    const fake = await startFakeOAuthServer({
      resourceScopes: ['read:jira:agent-interface', 'delete:jira', 'manage'],
    });
    stand.trackers = JSON.stringify({ jira: fake.mcpUrl });
    try {
      const h = harness(tempDir('mcp-home-'), []);
      const { name } = await h.service.connectTracker('jira');

      const { authorizeUrl, signInId } = await h.oauth.start(null, name);
      expect(
        new URL(authorizeUrl ?? '').searchParams.get('scope')?.split(' '),
      ).toEqual([
        'read:me',
        'read:account',
        'offline_access',
        'read:jira:agent-interface',
        'write:jira:agent-interface',
        'search:jira:agent-interface',
      ]);

      h.oauth.cancel(signInId ?? '');
      expect(h.oauth.status(signInId ?? '').state).toBe('expired');
      expect((await h.service.overview()).servers).toMatchObject([
        { name: 'jira', status: 'needs_sign_in' },
      ]);
    } finally {
      stand.trackers = null;
      await fake.close();
    }
  });

  it('keeps another server that holds the tracker’s name, and counts no project’s own copy as connected', async () => {
    const h = harness(tempDir('mcp-home-'), [
      { id: 'web', name: 'Web', folder: '/tmp/web' },
    ]);
    const remote = (url: string): McpServerInput => ({
      kind: 'remote',
      url,
      auth: 'none',
    });
    await h.service.add(null, 'linear', remote('https://mcp.example.com/mcp'));
    await h.service.add('web', 'own', remote('https://mcp.linear.app/mcp'));
    expect((await h.service.overview()).trackers[0]).toMatchObject({
      added: false,
    });

    expect(await h.service.connectTracker('linear')).toEqual({
      name: 'linear-2',
    });
  });
});
