import { chmodSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { NotFoundException } from '@packages/common';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';

import type { RuntimeInfo } from '../../../auth/runtime';
import {
  type FakeKeychain,
  fakeKeychain,
} from '../../agents/__tests__/fake-keychain';
import { tempDir } from '../../agents/__tests__/temp-dir';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import type { AccountConnections } from '../../agents/services/account-connections.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import {
  McpGatewayDirectory,
  type McpGatewayTurnQuery,
} from '../../agents/services/mcp-gateway-directory';
import type { CliProfileDirs } from '../../app-settings/app-settings.types';
import type { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import type { RunHomes } from '../../machines/services/run-homes.registry';
import type { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type { ProjectsService } from '../../projects/services/projects.service';
import type { AgentKind } from '../../runs/runs.types';
import {
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from '../__tests__/loopback-mcp-server';
import { tempListsStore } from '../__tests__/mcp-registry-fixtures';
import { McpClientPool } from './mcp-client-pool.service';
import { McpDiscoveryService } from './mcp-discovery.service';
import { McpGatewayService } from './mcp-gateway.service';
import { McpOAuthService } from './mcp-oauth.service';
import { McpRegistryService } from './mcp-registry.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import { McpServerProcesses } from './mcp-server-processes.service';
import { McpServerRuntime } from './mcp-server-runtime.service';
import { McpServerStoreService } from './mcp-server-store.service';

// Ports nothing can listen on unprivileged, so no check leaves the machine.
const LINEAR_A = 'http://127.0.0.1:1/mcp';
const LINEAR_B = 'http://127.0.0.1:2/mcp';

interface Harness {
  store: McpServerStoreService;
  discovery: McpDiscoveryService;
  registry: McpRegistryService;
  gateway: McpGatewayService;
  keychain: FakeKeychain;
  pool: McpClientPool;
  checks: MockInstance<McpServerRuntime['check']>;
}

/** The registry over a real store and real Claude config files in a temp home. */
function harness(
  home: string,
  configProfiles: { agent: AgentKind; dir: string; name: string }[],
  projectRows: { id: string; name: string; folder: string }[] = [],
): Harness {
  const projects = {
    get: (id: string) => {
      const row = projectRows.find((project) => project.id === id);
      return row === undefined
        ? Promise.reject(
            new NotFoundException('PROJECT_NOT_FOUND', `No project ${id}`),
          )
        : Promise.resolve(row);
    },
    mcpRegistryDisabled: () => Promise.resolve([]),
  } as unknown as ProjectsService;
  const claude = new ClaudeAdapter({ homeDir: home });
  const adapters = {
    all: () => new Map([['claude', claude]]),
    for: () => claude,
  } as unknown as AgentAdapterRegistry;
  const store = new McpServerStoreService({
    root: tempDir('mcp-move-root-'),
  });
  const keychain = fakeKeychain();
  const secrets = new McpSecretsService(keychain.run);
  const events = new McpRegistryEventBus();
  const oauth = new McpOAuthService(store, secrets, events, {
    port: 47615,
  } as RuntimeInfo);
  const pool = new McpClientPool(
    new McpServerProcesses(),
    { idleMinutes: 60 } as AgentSessionRegistry,
    { version: 'test' } as RuntimeInfo,
  );
  const runtime = new McpServerRuntime(
    store,
    secrets,
    pool,
    projects,
    events,
    oauth,
    tempListsStore(),
  );
  runtime.onModuleInit();
  const checks = vi.spyOn(runtime, 'check');
  const discovery = new McpDiscoveryService(
    adapters,
    { listAll: () => Promise.resolve(projectRows) } as unknown as ProjectDao,
    store,
    {
      read: () => ({ settings: { configProfiles } }),
    } as unknown as AppSettingsSnapshotService,
  );
  const registry = new McpRegistryService(
    store,
    secrets,
    discovery,
    projects,
    events,
    new ProjectEventBus(),
    runtime,
    oauth,
    { offByAgent: () => [] } as unknown as AccountConnections,
  );
  const gateway = new McpGatewayService(
    new McpGatewayDirectory(),
    store,
    runtime,
    projects,
    discovery,
    { of: () => null } as unknown as RunHomes,
  );
  gateway.onModuleInit();
  return { store, discovery, registry, gateway, keychain, pool, checks };
}

function turnOf(
  options: Partial<McpGatewayTurnQuery> = {},
): McpGatewayTurnQuery {
  return {
    runId: 'run-1',
    memberId: 'member-1',
    projectId: null,
    agent: 'claude',
    configDir: null,
    cwd: '/work/app',
    memberDisabled: [],
    readOnly: false,
    ...options,
  };
}

function writeClaudeConfig(
  dir: string,
  servers: Record<string, unknown>,
): void {
  writeFileSync(
    join(dir, '.claude.json'),
    JSON.stringify({ mcpServers: servers }, null, 2),
    'utf8',
  );
}

function keyed(url: string): Record<string, unknown> {
  return {
    type: 'http',
    url,
    headers: { Authorization: 'Bearer linear-key-0123456789' },
  };
}

describe('McpRegistryService moves a server out of the CLI profiles', () => {
  let home: string;
  let work: string;
  let profiles: CliProfileDirs;
  const servers: LoopbackMcpServer[] = [];
  let h: Harness | null = null;

  beforeEach(() => {
    home = tempDir('mcp-move-home-');
    work = tempDir('mcp-move-work-');
    profiles = [{ agentKind: 'claude', dir: work }];
  });

  afterEach(async () => {
    // A check left running logs its failure inside a later spec file's tests.
    await Promise.allSettled(
      h?.checks.mock.results.map((result): unknown => result.value) ?? [],
    );
    h?.pool.onApplicationShutdown();
    h = null;
    await Promise.all(servers.splice(0).map((server) => server.close()));
  });

  function setUp(
    defaults: Record<string, unknown>,
    inWork: Record<string, unknown> = {},
    projectRows: { id: string; name: string; folder: string }[] = [],
  ): Harness {
    writeClaudeConfig(home, defaults);
    writeClaudeConfig(work, inWork);
    h = harness(
      home,
      [{ agent: 'claude', dir: work, name: 'work' }],
      projectRows,
    );
    return h;
  }

  it('lists one candidate for a URL two profiles hold, ticked only in the default profile', async () => {
    const { discovery } = setUp(
      { linear: keyed(LINEAR_A) },
      { linear: keyed(LINEAR_A) },
    );

    const { servers: listed } = await discovery.list(profiles);

    expect(listed).toHaveLength(1);
    const sources = listed[0]?.sources ?? [];
    expect(sources).toHaveLength(2);
    expect(sources.find((source) => source.profile === null)?.ticked).toBe(
      true,
    );
    expect(sources.find((source) => source.profile === work)?.ticked).toBe(
      false,
    );
  });

  it('ticks no further profile of a keyed server once Geniro holds it, and moves nothing for it by default', async () => {
    const { discovery, registry, store } = setUp(
      { linear: keyed(LINEAR_A) },
      { linear: keyed(LINEAR_A) },
    );
    const key = (await discovery.list(profiles)).servers[0]?.key ?? '';
    await registry.move([{ key }], profiles);

    const { servers: listed } = await discovery.list(profiles);
    const sources = listed[0]?.sources ?? [];

    expect(listed[0]?.inGeniro).toBe('global/linear');
    expect(sources.find((source) => source.profile === work)).toMatchObject({
      moved: false,
      ticked: false,
    });
    expect(await registry.move([{ key }], profiles)).toEqual({
      moved: [],
      skipped: [{ key, reason: 'No profile of it is ticked' }],
    });
    expect(
      (await store.files(null).get('linear'))?.value?.movedFrom,
    ).toHaveLength(1);
  });

  it('ticks a no-sign-in command server in every profile that holds it, and moves it from both', async () => {
    const command = { command: 'false', args: ['tool-mcp'] };
    const { discovery, registry, store } = setUp(
      { tool: command },
      { tool: command },
    );

    const { servers: listed } = await discovery.list(profiles);
    const [tool] = listed;

    expect(listed).toHaveLength(1);
    expect(tool?.sources.every((source) => source.ticked)).toBe(true);
    expect(await registry.move([{ key: tool?.key ?? '' }], profiles)).toEqual({
      moved: ['global/tool'],
      skipped: [],
    });
    expect(
      (await store.files(null).get('tool'))?.value?.movedFrom,
    ).toHaveLength(2);
  });

  it('moves the default copy only, and switches it off for the default profile once the server is ready', async () => {
    const live = await startLoopbackMcpServer({ tools: ['echo'] });
    servers.push(live);
    const keyedLive = {
      type: 'http',
      url: live.url,
      headers: { Authorization: 'Bearer linear-key-0123456789' },
    };
    const { discovery, registry, store, gateway } = setUp(
      { linear: keyedLive },
      { linear: keyedLive },
    );
    const key = (await discovery.list(profiles)).servers[0]?.key ?? '';

    expect(await registry.move([{ key }], profiles)).toEqual({
      moved: ['global/linear'],
      skipped: [],
    });
    const movedFrom =
      (await store.files(null).get('linear'))?.value?.movedFrom ?? [];
    expect(movedFrom).toEqual([
      expect.objectContaining({ cli: 'claude', profile: null, name: 'linear' }),
    ]);
    expect(await registry.copySecrets(null, 'linear')).toMatchObject({
      secretsMissing: [],
    });
    expect(await registry.check(null, 'linear')).toMatchObject({
      status: 'ready',
    });

    expect(
      (await gateway.forTurn(turnOf({ configDir: work }))).cliOff,
    ).not.toContain('linear');
    expect(
      (await gateway.forTurn(turnOf({ configDir: null }))).cliOff,
    ).toContain('linear');
  });

  it('treats a CLI server of a moved name at a new address as a server not moved yet, and keeps it on', async () => {
    const live = await startLoopbackMcpServer({ tools: ['echo'] });
    servers.push(live);
    const { discovery, registry, gateway } = setUp(
      { tool: { type: 'http', url: live.url } },
      {},
    );
    const key = (await discovery.list(profiles)).servers[0]?.key ?? '';
    await registry.move([{ key }], profiles);
    await registry.check(null, 'tool');
    expect((await gateway.forTurn(turnOf())).cliOff).toEqual(['tool']);
    expect((await discovery.list(profiles)).servers).toEqual([]);

    writeClaudeConfig(home, { tool: { type: 'http', url: LINEAR_B } });

    expect((await discovery.list(profiles)).servers).toMatchObject([
      { target: expect.stringContaining(new URL(LINEAR_B).host) },
    ]);
    expect((await gateway.forTurn(turnOf())).cliOff).toEqual([]);
  });

  it('lists one name found at two URLs as two servers, the second named for its profile', async () => {
    const { discovery } = setUp(
      { linear: keyed(LINEAR_A) },
      { linear: keyed(LINEAR_B) },
    );

    const { servers: listed } = await discovery.list(profiles);
    const byName = new Map(listed.map((server) => [server.name, server]));

    expect(listed).toHaveLength(2);
    expect(byName.get('linear')).toMatchObject({ renamedFrom: null });
    expect(byName.get('linear')?.sources.map((s) => s.profile)).toEqual([null]);
    expect(byName.get('linear-work')).toMatchObject({
      renamedFrom: 'linear',
    });
    expect(byName.get('linear-work')?.sources.map((s) => s.profile)).toEqual([
      work,
    ]);
  });

  it('moving one of two same-named servers switches off only its own copy and leaves the other to move', async () => {
    const { discovery, registry, store } = setUp(
      { linear: keyed(LINEAR_A) },
      { linear: keyed(LINEAR_B) },
    );
    const listed = (await discovery.list(profiles)).servers;
    const keyA = listed.find((server) => server.name === 'linear')?.key ?? '';

    expect(await registry.move([{ key: keyA }], profiles)).toEqual({
      moved: ['global/linear'],
      skipped: [],
    });
    expect(
      (await store.files(null).get('linear'))?.value?.movedFrom ?? [],
    ).toEqual([expect.objectContaining({ profile: null })]);
    expect((await discovery.list(profiles)).servers).toMatchObject([
      {
        name: 'linear-work',
        sources: [expect.objectContaining({ profile: work, moved: false })],
      },
    ]);
  });

  it('skips a server whose list folder Geniro may not write, naming the folder and what to do', async () => {
    const { discovery, registry, store } = setUp({ linear: keyed(LINEAR_A) });
    const key = (await discovery.list(profiles)).servers[0]?.key ?? '';
    const folder = join(store.root, 'global');
    mkdirSync(folder, { recursive: true });
    chmodSync(folder, 0o500);
    try {
      expect(await registry.move([{ key }], profiles)).toEqual({
        moved: [],
        skipped: [
          {
            key,
            reason: `Geniro is not allowed to write to ${folder}. Check that folder’s permissions, then try again.`,
          },
        ],
      });
    } finally {
      chmodSync(folder, 0o700);
    }
  });

  it('moving both writes two files, each naming only its own source as moved from', async () => {
    const { discovery, registry, store } = setUp(
      { linear: keyed(LINEAR_A) },
      { linear: keyed(LINEAR_B) },
    );
    const listed = (await discovery.list(profiles)).servers;
    const keyA = listed.find((server) => server.name === 'linear')?.key ?? '';
    const keyB =
      listed.find((server) => server.name === 'linear-work')?.key ?? '';

    const result = await registry.move(
      [{ key: keyA }, { key: keyB }],
      profiles,
    );

    expect(result.skipped).toEqual([]);
    expect([...result.moved].sort()).toEqual([
      'global/linear',
      'global/linear-work',
    ]);
    const first =
      (await store.files(null).get('linear'))?.value?.movedFrom ?? [];
    const second =
      (await store.files(null).get('linear-work'))?.value?.movedFrom ?? [];
    expect(first).toEqual([expect.objectContaining({ profile: null })]);
    expect(second).toEqual([expect.objectContaining({ profile: work })]);
  });

  it('writes the name an item gives, in place of the one it was found under', async () => {
    const { discovery, registry, store } = setUp(
      {},
      { linear: keyed(LINEAR_B) },
    );
    const key = (await discovery.list(profiles)).servers[0]?.key ?? '';

    expect(
      await registry.move([{ key, name: 'linear-personal' }], profiles),
    ).toEqual({ moved: ['global/linear-personal'], skipped: [] });
    expect(await store.files(null).get('linear-personal')).not.toBeNull();
    expect(await store.files(null).get('linear-work')).toBeNull();
  });

  it('after a move, the other profile’s copy is listed as already in Geniro, and moving it by its tick adds its source to the same file', async () => {
    const { discovery, registry, store } = setUp(
      { linear: keyed(LINEAR_A) },
      { linear: keyed(LINEAR_A) },
    );
    const key = (await discovery.list(profiles)).servers[0]?.key ?? '';
    expect(await registry.move([{ key }], [])).toEqual({
      moved: ['global/linear'],
      skipped: [],
    });

    const { servers: listed } = await discovery.list(profiles, {
      agentKind: 'claude',
      dir: work,
    });

    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ key, inGeniro: 'global/linear' });
    expect(
      (await discovery.list(profiles, { agentKind: 'claude', dir: null }))
        .servers,
    ).toEqual([]);
    const sources = (listed[0]?.sources ?? [])
      .filter((source) => !source.moved)
      .map((source) => source.id);

    expect(await registry.move([{ key, sources }], profiles)).toEqual({
      moved: ['global/linear'],
      skipped: [],
    });
    const movedFrom =
      (await store.files(null).get('linear'))?.value?.movedFrom ?? [];
    expect(movedFrom).toHaveLength(2);
    expect(movedFrom).toContainEqual(
      expect.objectContaining({ cli: 'claude', profile: work }),
    );
    expect(
      readdirSync(join(store.root, 'global')).filter((file) =>
        file.endsWith('.mcp.yaml'),
      ),
    ).toEqual(['linear.mcp.yaml']);
  });

  it('moves only the sources an item names, and skips an item whose named sources are not movable', async () => {
    const { discovery, registry, store } = setUp(
      { linear: keyed(LINEAR_A) },
      { linear: keyed(LINEAR_A) },
    );
    const listed = (await discovery.list(profiles)).servers[0];
    const key = listed?.key ?? '';
    const workSourceId =
      listed?.sources.find((source) => source.profile === work)?.id ?? '';

    expect(
      await registry.move([{ key, sources: [workSourceId] }], profiles),
    ).toEqual({ moved: ['global/linear'], skipped: [] });
    const movedFrom =
      (await store.files(null).get('linear'))?.value?.movedFrom ?? [];
    expect(movedFrom).toEqual([expect.objectContaining({ profile: work })]);

    const refused = await registry.move(
      [{ key, sources: ['no-such-source'] }],
      profiles,
    );
    expect(refused.moved).toEqual([]);
    expect(refused.skipped).toEqual([{ key, reason: expect.any(String) }]);
    expect(refused.skipped[0]?.reason.length ?? 0).toBeGreaterThan(0);
  });

  it('lists the registry ids that hold a server in any place as heldIn', async () => {
    const folder = tempDir('mcp-move-project-');
    const { discovery, registry } = setUp(
      { linear: keyed(LINEAR_A) },
      { linear: keyed(LINEAR_A) },
      [{ id: 'p1', name: 'App', folder }],
    );
    const key = (await discovery.list(profiles)).servers[0]?.key ?? '';
    expect((await discovery.list(profiles)).servers[0]?.heldIn).toEqual([]);

    await registry.move([{ key }], []);
    const inGlobal = await discovery.list(profiles, {
      agentKind: 'claude',
      dir: work,
    });
    expect(inGlobal.servers[0]?.heldIn).toEqual(['global/linear']);

    await registry.move(
      [
        {
          key,
          projectId: 'p1',
          sources: inGlobal.servers[0]?.sources.map((s) => s.id),
        },
      ],
      profiles,
    );
    const { candidates } = await discovery.candidates(profiles);
    expect(candidates[0]?.heldIn).toEqual([
      'global/linear',
      'project/p1/linear',
    ]);
  });

  it('moves a server found in a CLI default profile into the project an item names', async () => {
    const folder = tempDir('mcp-move-project-');
    const { discovery, registry, store } = setUp(
      { linear: keyed(LINEAR_A) },
      {},
      [{ id: 'p1', name: 'App', folder }],
    );
    const listed = (await discovery.list(profiles)).servers[0];
    expect(listed?.destination).toBe('global');

    expect(
      await registry.move(
        [{ key: listed?.key ?? '', projectId: 'p1' }],
        profiles,
      ),
    ).toEqual({ moved: ['project/p1/linear'], skipped: [] });
    expect(await store.files('p1').get('linear')).not.toBeNull();
    expect(await store.files(null).get('linear')).toBeNull();
    expect((await discovery.list(profiles)).servers).toEqual([]);
  });

  it('ties a CLI copy to the server a project already holds when an item names that project', async () => {
    const live = await startLoopbackMcpServer({ tools: ['echo'] });
    servers.push(live);
    const folder = tempDir('mcp-move-project-');
    const { discovery, registry, store } = setUp(
      { linear: keyed(live.url) },
      {},
      [{ id: 'p1', name: 'App', folder }],
    );
    await registry.add('p1', 'linear-app', {
      kind: 'remote',
      url: live.url,
      auth: 'none',
    });
    const listed = (await discovery.list(profiles)).servers[0];
    expect(listed?.inGeniro).toBeNull();
    expect(listed?.heldIn).toEqual(['project/p1/linear-app']);

    expect(
      await registry.move(
        [
          {
            key: listed?.key ?? '',
            projectId: 'p1',
            sources: listed?.sources.map((source) => source.id),
          },
        ],
        profiles,
      ),
    ).toEqual({ moved: ['project/p1/linear-app'], skipped: [] });
    expect(
      (await store.files('p1').get('linear-app'))?.value?.movedFrom,
    ).toEqual([expect.objectContaining({ cli: 'claude', profile: null })]);
    expect(await store.files('p1').get('linear')).toBeNull();
  });
});
