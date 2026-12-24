import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { NotFoundException } from '@packages/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RuntimeInfo } from '../../../auth/runtime';
import { fakeKeychain } from '../../agents/__tests__/fake-keychain';
import { tempDir } from '../../agents/__tests__/temp-dir';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import {
  McpGatewayDirectory,
  type McpGatewayTurnQuery,
} from '../../agents/services/mcp-gateway-directory';
import type { ProjectsService } from '../../projects/services/projects.service';
import {
  freePort,
  type LoopbackMcpOffers,
  type LoopbackMcpServer,
  startLoopbackMcpServer,
  startSilentServer,
} from '../__tests__/loopback-mcp-server';
import {
  putServer,
  rewriteServer,
  tempListsStore,
} from '../__tests__/mcp-registry-fixtures';
import {
  STDIO_SERVER_ENV,
  writeCountedListServerScript,
  writeCwdToolServerScript,
  writeStdioServerScript,
} from '../__tests__/stdio-mcp-server';
import {
  RateLimitedError,
  RequestRefusedError,
} from '../utils/connection-problem';
import { discoveredKeyOf } from '../utils/mcp-cli-definition';
import { callRegistryTool } from '../utils/mcp-task-call';
import { McpClientPool } from './mcp-client-pool.service';
import { type McpDiscoveryService, movedKey } from './mcp-discovery.service';
import {
  McpGatewayService,
  McpServerUnreachableError,
} from './mcp-gateway.service';
import { McpOAuthService } from './mcp-oauth.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import type { McpServerListsStore } from './mcp-server-lists.store';
import { McpServerProcesses } from './mcp-server-processes.service';
import { McpServerRuntime } from './mcp-server-runtime.service';
import { mcpServerId, McpServerStoreService } from './mcp-server-store.service';

const LINEAR = {
  kind: 'remote',
  url: 'https://mcp.linear.app/mcp',
  transport: 'streamable-http',
};
const NOTION = {
  kind: 'remote',
  url: 'https://mcp.notion.com/mcp',
  transport: 'streamable-http',
};

const servers: LoopbackMcpServer[] = [];
const pools: McpClientPool[] = [];

afterEach(async () => {
  for (const pool of pools.splice(0)) {
    pool.onApplicationShutdown();
  }
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function serve(
  offers: LoopbackMcpOffers = {},
): Promise<LoopbackMcpServer> {
  const server = await startLoopbackMcpServer(offers);
  servers.push(server);
  return server;
}

interface Harness {
  pool: McpClientPool;
  store: McpServerStoreService;
  gateway: McpGatewayService;
  directory: McpGatewayDirectory;
  runtime: McpServerRuntime;
  lists: McpServerListsStore;
  disabled: Map<string, string[]>;
  /** CLI source names whose copy the CLI now defines at another address. */
  redefined: Set<string>;
}

/**
 * The gateway over a real store, real Keychain-backed secrets and a real client
 * pool; `launch` hands a second harness the first one's data folder, as a
 * daemon started again finds it.
 */
function harness(
  folders: Record<string, string> = {},
  launch?: { root: string; lists: string },
): Harness {
  const disabled = new Map<string, string[]>();
  const projects = {
    get: (id: string) =>
      id in folders
        ? Promise.resolve({ id, folder: folders[id], name: `Project ${id}` })
        : Promise.reject(
            new NotFoundException('PROJECT_NOT_FOUND', `No project ${id}`),
          ),
    mcpRegistryDisabled: (id: string) =>
      Promise.resolve(disabled.get(id) ?? []),
  } as unknown as ProjectsService;
  const events = new McpRegistryEventBus();
  const store = new McpServerStoreService(
    { root: launch?.root ?? tempDir('mcp-gateway-root-') },
    events,
  );
  const lists = tempListsStore(launch?.lists);
  const pool = new McpClientPool(
    new McpServerProcesses(),
    { idleMinutes: 60 } as AgentSessionRegistry,
    { version: 'test' } as RuntimeInfo,
  );
  pools.push(pool);
  const secrets = new McpSecretsService(fakeKeychain().run);
  const runtime = new McpServerRuntime(
    store,
    secrets,
    pool,
    projects,
    events,
    new McpOAuthService(store, secrets, events, {
      port: 47615,
    } as RuntimeInfo),
    lists,
  );
  const directory = new McpGatewayDirectory();
  const redefined = new Set<string>();
  const gateway = new McpGatewayService(
    directory,
    store,
    runtime,
    projects,
    cliCopiesAsMoved(store, Object.keys(folders), redefined),
  );
  gateway.onModuleInit();
  return {
    pool,
    store,
    gateway,
    directory,
    runtime,
    lists,
    disabled,
    redefined,
  };
}

/** CLIs that still define every moved source as it was moved, but for the names in `redefined`. */
function cliCopiesAsMoved(
  store: McpServerStoreService,
  projectIds: readonly string[],
  redefined: ReadonlySet<string>,
): McpDiscoveryService {
  return {
    copyIdentities: async () => {
      const copies = new Map<string, { identity: string; name: string }>();
      for (const projectId of [null, ...projectIds]) {
        for (const stored of await store.files(projectId).list()) {
          for (const from of stored.value?.movedFrom ?? []) {
            copies.set(movedKey(from), {
              identity: redefined.has(from.name)
                ? 'elsewhere'
                : (from.match ?? discoveredKeyOf(stored.value!)),
              name: from.name,
            });
          }
        }
      }
      return copies;
    },
  } as unknown as McpDiscoveryService;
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

/** The tool names a member reaches on a registry server, or null when it was not offered. */
function toolNamesVia(
  h: Harness,
  name: string,
  memberId = 'member-1',
): Promise<{ value: string[] } | null> {
  return h.gateway.use('run-1', memberId, name, async (client) =>
    (await client.listTools()).tools.map((tool) => tool.name),
  );
}

async function unreachableUrl(): Promise<string> {
  return `http://127.0.0.1:${await freePort()}/mcp`;
}

describe('McpGatewayService.forTurn', () => {
  it('offers the global servers to every turn, and a project servers to its own turns', async () => {
    const h = harness({ 'p-1': tempDir('mcp-gateway-folder-') });
    await putServer(h.store, null, 'linear', LINEAR);
    await putServer(h.store, 'p-1', 'notion', NOTION);

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      cliOff: [],
    });
    expect(await h.gateway.forTurn(turnOf({ projectId: 'p-1' }))).toMatchObject(
      {
        servers: ['linear', 'notion'],
        cliOff: [],
      },
    );
  });

  it('reaches the gateway through the agents seam, which hands it each turn', async () => {
    const h = harness();
    await putServer(h.store, null, 'linear', LINEAR);

    expect(await h.directory.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      cliOff: [],
    });
  });

  it('serves a project server in place of a global one of the same name', async () => {
    const globalServer = await serve({ tools: ['global-tool'] });
    const projectServer = await serve({ tools: ['project-tool'] });
    const h = harness({ 'p-1': tempDir('mcp-gateway-folder-') });
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: globalServer.url,
      transport: 'streamable-http',
    });
    await putServer(h.store, 'p-1', 'linear', {
      kind: 'remote',
      url: projectServer.url,
      transport: 'streamable-http',
    });

    expect(await h.gateway.forTurn(turnOf({ projectId: 'p-1' }))).toMatchObject(
      { servers: ['linear'] },
    );
    expect(await toolNamesVia(h, 'linear')).toEqual({
      value: ['project-tool'],
    });
  });

  it("removes a global server from a project's turns when the project switches it off", async () => {
    const h = harness({ 'p-1': tempDir('mcp-gateway-folder-') });
    await putServer(h.store, null, 'linear', LINEAR);
    await putServer(h.store, null, 'notion', NOTION);
    h.disabled.set('p-1', ['linear']);

    expect(
      (await h.gateway.forTurn(turnOf({ projectId: 'p-1' }))).servers,
    ).toEqual(['notion']);
    expect((await h.gateway.forTurn(turnOf())).servers).toEqual([
      'linear',
      'notion',
    ]);
  });

  it('removes what a member switched off by its registry id, not by its bare name', async () => {
    const h = harness({ 'p-1': tempDir('mcp-gateway-folder-') });
    await putServer(h.store, null, 'linear', LINEAR);
    await putServer(h.store, 'p-1', 'notion', NOTION);
    const forProject = turnOf({ projectId: 'p-1' });

    expect(
      (
        await h.gateway.forTurn({
          ...forProject,
          memberDisabled: ['global/linear'],
        })
      ).servers,
    ).toEqual(['notion']);
    expect(
      (await h.gateway.forTurn({ ...forProject, memberDisabled: ['linear'] }))
        .servers,
    ).toEqual(['linear', 'notion']);
    expect(
      (
        await h.gateway.forTurn({
          ...forProject,
          memberDisabled: ['project/p-1/notion'],
        })
      ).servers,
    ).toEqual(['linear']);
  });

  it('leaves out a server that is not approved, switched off, short of a key, signed in by OAuth, or unreadable', async () => {
    const h = harness();
    await putServer(h.store, null, 'plain', LINEAR);
    await putServer(h.store, null, 'unapproved', LINEAR, false);
    await putServer(h.store, null, 'switched-off', {
      ...LINEAR,
      enabled: false,
    });
    await putServer(h.store, null, 'keyed', {
      ...NOTION,
      headers: { Authorization: { secret: true } },
    });
    await putServer(h.store, null, 'oauth', { ...NOTION, auth: 'oauth' });
    writeFileSync(h.store.files(null).pathOf('broken'), 'enabled: [', 'utf8');

    expect((await h.gateway.forTurn(turnOf())).servers).toEqual(['plain']);
  });

  it('offers a server whose last connection failed, and switches no CLI copy off for it', async () => {
    const h = harness();
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: await unreachableUrl(),
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
      ],
    });
    await h.runtime.check(null, 'linear');

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      cliOff: [],
    });
  });

  it('tells a turn once of a server it offers whose last connection failed, and again when it fails after working', async () => {
    const h = harness();
    const dead = await unreachableUrl();
    await putServer(h.store, null, 'linear', { ...LINEAR, url: dead });
    await h.runtime.check(null, 'linear');
    const failed = [
      { server: 'linear', copy: null, reason: expect.any(String) },
    ];

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      notes: failed,
    });
    expect((await h.gateway.forTurn(turnOf())).notes).toEqual([]);
    expect((await h.gateway.forPlace(turnOf())).notes).toEqual([]);

    await rewriteServer(h.store, null, 'linear', {
      ...LINEAR,
      url: (await serve()).url,
    });
    await h.runtime.check(null, 'linear');
    expect((await h.gateway.forTurn(turnOf())).notes).toEqual([]);

    await rewriteServer(h.store, null, 'linear', { ...LINEAR, url: dead });
    await h.runtime.check(null, 'linear');
    expect((await h.gateway.forTurn(turnOf())).notes).toEqual(failed);
  });

  it('switches a moved CLI copy off only for the CLI, profile and folder it was moved from', async () => {
    const folder = tempDir('mcp-gateway-folder-');
    const inside = join(folder, 'sub');
    const sibling = `${folder}-other`;
    mkdirSync(inside, { recursive: true });
    mkdirSync(sibling);
    try {
      const h = harness();
      const live = await serve();
      await putServer(h.store, null, 'linear-own', {
        ...LINEAR,
        url: live.url,
        movedFrom: [
          { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
        ],
      });
      await putServer(h.store, null, 'codex-own', {
        ...LINEAR,
        url: live.url,
        movedFrom: [
          { cli: 'codex', profile: null, scope: 'user', name: 'codex-own' },
        ],
      });
      await putServer(h.store, null, 'profile-own', {
        ...LINEAR,
        url: live.url,
        movedFrom: [
          {
            cli: 'claude',
            profile: '/profiles/work',
            scope: 'user',
            name: 'profile-own',
          },
        ],
      });
      await putServer(h.store, null, 'folder-own', {
        ...LINEAR,
        url: live.url,
        movedFrom: [
          {
            cli: 'claude',
            profile: null,
            scope: 'project',
            folder,
            name: 'folder-own',
          },
        ],
      });
      for (const name of [
        'linear-own',
        'codex-own',
        'profile-own',
        'folder-own',
      ]) {
        await h.runtime.check(null, name);
      }

      expect(
        (await h.gateway.forTurn(turnOf({ cwd: '/elsewhere' }))).cliOff,
      ).toEqual(['linear']);
      expect(
        (
          await h.gateway.forTurn(
            turnOf({ cwd: '/elsewhere', configDir: '/profiles/work' }),
          )
        ).cliOff,
      ).toEqual(['profile-own']);
      expect((await h.gateway.forTurn(turnOf({ cwd: inside }))).cliOff).toEqual(
        ['folder-own', 'linear'],
      );
      expect(
        (await h.gateway.forTurn(turnOf({ cwd: sibling }))).cliOff,
      ).toEqual(['linear']);
      expect(
        (await h.gateway.forTurn(turnOf({ agent: 'codex', cwd: '/elsewhere' })))
          .cliOff,
      ).toEqual(['codex-own']);
      expect(
        (
          await h.gateway.forTurn(
            turnOf({ agent: 'cursor-agent', cwd: '/elsewhere' }),
          )
        ).cliOff,
      ).toEqual([]);
    } finally {
      rmSync(sibling, { recursive: true, force: true });
    }
  });

  it('keeps a moved CLI copy on until its Geniro copy has been reached', async () => {
    const h = harness();
    const live = await serve();
    await putServer(h.store, null, 'linear-own', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
      ],
    });

    const place = await h.gateway.forPlace(turnOf());
    expect(place.servers).toEqual(['linear-own']);
    expect(place.cliOff).toEqual([]);

    await h.runtime.check(null, 'linear-own');
    expect((await h.gateway.forTurn(turnOf())).cliOff).toEqual(['linear']);
  });

  it('remembers which CLI copy each offered server stands in for', async () => {
    const h = harness();
    const live = await serve();
    await putServer(h.store, null, 'linear-own', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
      ],
    });
    await putServer(h.store, null, 'notion', { ...NOTION, url: live.url });
    await h.runtime.check(null, 'linear-own');

    await h.gateway.forTurn(turnOf());

    expect([...h.gateway.copiesOff('run-1', 'member-1')]).toEqual([
      ['linear-own', ['linear']],
    ]);
  });

  it('keeps on a CLI server of the moved name that its CLI now defines at another address', async () => {
    const h = harness();
    const live = await serve();
    await putServer(h.store, null, 'linear-own', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
      ],
    });
    await h.runtime.check(null, 'linear-own');

    h.redefined.add('linear');

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear-own'],
      cliOff: [],
    });
  });

  it('keeps a moved copy off when the member, the project or the global switch turns the Geniro server off', async () => {
    const h = harness({ p1: '/work/p1' });
    const live = await serve();
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
      ],
    });
    await h.runtime.check(null, 'linear');

    expect(
      await h.gateway.forTurn(turnOf({ memberDisabled: ['global/linear'] })),
    ).toMatchObject({ servers: [], cliOff: ['linear'], notes: [] });
    h.disabled.set('p1', ['linear']);
    expect(await h.gateway.forTurn(turnOf({ projectId: 'p1' }))).toMatchObject({
      servers: [],
      cliOff: ['linear'],
      notes: [],
    });
  });

  it('keeps a copy the user set on, whatever the Geniro server does', async () => {
    const h = harness();
    const live = await serve();
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        {
          cli: 'claude',
          profile: null,
          scope: 'user',
          name: 'linear',
          on: true,
        },
      ],
    });
    await h.runtime.check(null, 'linear');

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      cliOff: [],
    });
  });

  it('keeps the copy on and says why while the Geniro server is not approved', async () => {
    const h = harness();
    await putServer(
      h.store,
      null,
      'linear',
      {
        ...LINEAR,
        movedFrom: [
          { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
        ],
      },
      false,
    );

    const turn = await h.gateway.forTurn(turnOf());

    expect(turn.cliOff).toEqual([]);
    expect(turn.notes).toEqual([
      { server: 'linear', copy: null, reason: 'not approved yet' },
      { server: 'linear', copy: 'linear', reason: 'not approved yet' },
    ]);
  });

  it('tells a run a broken server once, whichever member of it asks next', async () => {
    const h = harness();
    await putServer(
      h.store,
      null,
      'linear',
      {
        ...LINEAR,
        movedFrom: [
          {
            cli: 'claude',
            profile: '/profiles/work',
            scope: 'user',
            name: 'linear',
          },
        ],
      },
      false,
    );

    expect(
      (
        await h.gateway.forTurn(
          turnOf({ memberId: 'manager', configDir: '/profiles/work' }),
        )
      ).notes,
    ).toEqual([
      { server: 'linear', copy: null, reason: 'not approved yet' },
      { server: 'linear', copy: 'linear', reason: 'not approved yet' },
    ]);
    expect(
      (await h.gateway.forTurn(turnOf({ memberId: 'middle' }))).notes,
    ).toEqual([]);
  });

  it('tells the first turn of another run of the same problems', async () => {
    const h = harness();
    await putServer(
      h.store,
      null,
      'linear',
      {
        ...LINEAR,
        movedFrom: [
          {
            cli: 'claude',
            profile: '/profiles/work',
            scope: 'user',
            name: 'linear',
          },
        ],
      },
      false,
    );
    await h.gateway.forTurn(
      turnOf({ memberId: 'manager', configDir: '/profiles/work' }),
    );

    expect(
      (await h.gateway.forTurn(turnOf({ runId: 'run-2', memberId: 'middle' })))
        .notes,
    ).toEqual([{ server: 'linear', copy: null, reason: 'not approved yet' }]);
  });

  it('does not repeat the warning when another member of the run is given none of the broken servers', async () => {
    const h = harness();
    await putServer(h.store, null, 'linear', LINEAR, false);

    expect(
      (await h.gateway.forTurn(turnOf({ memberId: 'manager' }))).notes,
    ).toEqual([{ server: 'linear', copy: null, reason: 'not approved yet' }]);
    expect(
      (
        await h.gateway.forTurn(
          turnOf({ memberId: 'middle', memberDisabled: ['global/linear'] }),
        )
      ).notes,
    ).toEqual([]);
    expect(
      (await h.gateway.forTurn(turnOf({ memberId: 'manager' }))).notes,
    ).toEqual([]);
  });

  it('names a project server with its project, and a global one with none', async () => {
    const h = harness({ 'p-1': tempDir('mcp-gateway-folder-') });
    await putServer(h.store, null, 'linear', LINEAR, false);
    await putServer(h.store, 'p-1', 'notion', NOTION, false);

    const turn = await h.gateway.forTurn(turnOf({ projectId: 'p-1' }));

    expect(turn.notes).toEqual([
      { server: 'linear', copy: null, reason: 'not approved yet' },
      {
        server: 'notion',
        copy: null,
        reason: 'not approved yet',
        project: { id: 'p-1', name: 'Project p-1' },
      },
    ]);
    expect(turn.notes?.[0]).not.toHaveProperty('project');
  });

  it('switches off a plugin or connector the user tied to the server by name alone', async () => {
    const h = harness();
    const live = await serve();
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        {
          cli: 'claude',
          profile: null,
          scope: 'connector',
          name: 'claude.ai Linear',
        },
      ],
    });
    h.redefined.add('claude.ai Linear');
    await h.runtime.check(null, 'linear');

    expect((await h.gateway.forTurn(turnOf())).cliOff).toEqual([
      'claude.ai Linear',
    ]);
  });

  it('names a CLI copy at the Geniro server’s address that stays on beside it, for a place', async () => {
    const h = harness();
    const live = await serve();
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        {
          cli: 'claude',
          profile: null,
          scope: 'user',
          name: 'linear',
          on: true,
        },
      ],
    });
    await h.runtime.check(null, 'linear');

    expect(
      await h.gateway.forPlace({
        projectId: null,
        agent: 'claude',
        configDir: null,
        cwd: '/work/app',
        memberDisabled: [],
      }),
    ).toMatchObject({ cliOff: [], duplicates: ['linear'] });
  });

  it('names a copy the user set on beside the server as loaded twice, whatever its address', async () => {
    const h = harness();
    const live = await serve();
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        {
          cli: 'claude',
          profile: null,
          scope: 'user',
          name: 'linear',
          on: true,
        },
      ],
    });
    h.redefined.add('linear');
    await h.runtime.check(null, 'linear');

    expect(
      await h.gateway.forPlace({
        projectId: null,
        agent: 'claude',
        configDir: null,
        cwd: '/work/app',
        memberDisabled: [],
      }),
    ).toMatchObject({ cliOff: [], duplicates: ['linear'] });
  });

  it('tells a turn which Geniro server a CLI copy on beside it repeats', async () => {
    const h = harness();
    const live = await serve();
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        {
          cli: 'claude',
          profile: null,
          scope: 'user',
          name: 'linear-own',
          on: true,
        },
      ],
    });
    await h.runtime.check(null, 'linear');

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      sameServers: [{ server: 'linear', copies: ['linear-own'] }],
    });
  });

  it('names no copy as loaded twice beside a Geniro server that does not work', async () => {
    const h = harness();
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: await unreachableUrl(),
      movedFrom: [
        {
          cli: 'claude',
          profile: null,
          scope: 'user',
          name: 'linear',
          on: true,
        },
      ],
    });
    await h.runtime.check(null, 'linear');
    const place = {
      projectId: null,
      agent: 'claude' as const,
      configDir: null,
      cwd: '/work/app',
      memberDisabled: [],
    };

    expect(await h.gateway.forPlace(place)).toMatchObject({ duplicates: [] });
    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      sameServers: [],
    });
  });

  it('switches nothing off for a moved server that is not offered', async () => {
    const h = harness();
    await putServer(
      h.store,
      null,
      'linear',
      {
        ...LINEAR,
        movedFrom: [
          { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
        ],
      },
      false,
    );

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      servers: [],
      cliOff: [],
    });
  });

  it('offers a read-only turn nothing, and forgets the offer of the turn before', async () => {
    const live = await serve({ tools: ['echo'] });
    const h = harness();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());
    expect(await toolNamesVia(h, 'linear')).toEqual({ value: ['echo'] });

    expect(await h.gateway.forTurn(turnOf({ readOnly: true }))).toMatchObject({
      servers: [],
      cliOff: [],
    });
    expect(await toolNamesVia(h, 'linear')).toBeNull();
  });
});

describe('McpGatewayService.forTurn — the first turn after the app starts again', () => {
  async function relaunched() {
    const offers: LoopbackMcpOffers = { tools: ['echo'], delayMs: 0 };
    const live = await serve(offers);
    const launch = {
      root: tempDir('mcp-gateway-root-'),
      lists: tempDir('mcp-gateway-lists-'),
    };
    const before = harness({}, launch);
    await putServer(before.store, null, 'linear', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
      ],
    });
    await before.runtime.check(null, 'linear');
    await before.lists.flushed();
    expect((await before.gateway.forTurn(turnOf())).cliOff).toEqual(['linear']);
    return { offers, after: harness({}, launch) };
  }

  it('reaches a moved server it knows only from the last launch, and runs this turn without the CLI copy', async () => {
    const { after } = await relaunched();

    expect(await after.gateway.forPlace(turnOf())).toMatchObject({
      cliOff: [],
    });
    expect(await after.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      cliOff: ['linear'],
    });
  });

  it('keeps the CLI copy on for a server that does not answer within the wait, and does not hold the turn for it', async () => {
    const { offers, after } = await relaunched();
    offers.delayMs = 3_000;
    after.gateway.cliOffWaitMs = 200;
    const started = Date.now();

    expect(await after.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      cliOff: [],
    });
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it('keeps the CLI copy on for a server that cannot be reached', async () => {
    const h = harness();
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: await unreachableUrl(),
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
      ],
    });

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      cliOff: [],
    });
  });
});

describe('McpGatewayService.forTurn — right after a Move', () => {
  it('waits for the check a Move started, so the first turn already runs without the CLI copy', async () => {
    const live = await serve({ tools: ['echo'] });
    const h = harness();
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: live.url,
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
      ],
    });

    h.gateway.firstContactWaitMs = 5_000;

    void h.runtime.check(null, 'linear');

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      cliOff: ['linear'],
    });
  });
});

describe('McpGatewayService.forTurn — a server whose last connection failed', () => {
  const COPY = {
    cli: 'claude',
    profile: null,
    scope: 'user',
    name: 'linear',
  };

  it.each([
    ['a global server', null, [COPY]],
    ['a global server with no CLI copy', null, []],
    ["a project's own server", 'p-1', [COPY]],
  ] as const)(
    'tries %s once more before warning, and says nothing when it answers',
    async (_, projectId, movedFrom) => {
      const h = harness(
        projectId === null ? {} : { [projectId]: tempDir('mcp-gateway-p-') },
      );
      const port = await freePort();
      await putServer(h.store, projectId, 'linear', {
        ...LINEAR,
        url: `http://127.0.0.1:${port}/mcp`,
        movedFrom,
      });
      await h.runtime.check(projectId, 'linear');
      await serve({ port, tools: ['echo'] });

      expect(await h.gateway.forTurn(turnOf({ projectId }))).toMatchObject({
        servers: ['linear'],
        cliOff: movedFrom.map((source) => source.name),
        notes: [],
      });
    },
  );

  it('tries once more a server whose very first connection failed in this turn', async () => {
    const live = await serve({ tools: ['echo'], unavailable: 1 });
    const h = harness();
    h.gateway.firstContactWaitMs = 5_000;
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: live.url,
      movedFrom: [COPY],
    });

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      servers: ['linear'],
      cliOff: ['linear'],
      notes: [],
    });
  });

  it.each([
    ['a global server', null],
    ["a project's own server", 'p-1'],
  ] as const)(
    'warns once about %s when the second try fails too, and tries one that refused no more for that run',
    async (_, projectId) => {
      const live = await serve({ tools: ['echo'], drops: 'tools/list' });
      const h = harness(
        projectId === null ? {} : { [projectId]: tempDir('mcp-gateway-p-') },
      );
      await putServer(h.store, projectId, 'linear', {
        ...LINEAR,
        url: live.url,
      });
      await h.runtime.check(projectId, 'linear');
      expect(live.connects()).toBe(1);

      expect((await h.gateway.forTurn(turnOf({ projectId }))).notes).toEqual([
        expect.objectContaining({ server: 'linear', copy: null }),
      ]);
      expect(live.connects()).toBe(2);

      expect((await h.gateway.forTurn(turnOf({ projectId }))).notes).toEqual(
        [],
      );
      expect(live.connects()).toBe(2);
    },
  );

  it('tries a silent server again behind every turn, a warned run included, and warns once', async () => {
    const silent = await startSilentServer();
    try {
      const h = harness();
      h.pool.connectTimeoutMs = 200;
      await putServer(h.store, null, 'linear', {
        ...LINEAR,
        url: silent.url,
      });
      await h.runtime.check(null, 'linear');
      const id = mcpServerId(null, 'linear');

      expect((await h.gateway.forTurn(turnOf())).notes).toEqual([
        expect.objectContaining({
          server: 'linear',
          reason: 'no answer in 0.2 s',
        }),
      ]);
      await h.runtime.checkEnded(id);
      expect(silent.requests()).toHaveLength(2);

      expect((await h.gateway.forTurn(turnOf())).notes).toEqual([]);
      await h.runtime.checkEnded(id);
      expect(silent.requests()).toHaveLength(3);
    } finally {
      await silent.close();
    }
  });

  it('never waits on a server that did not answer last time, for any run of it', async () => {
    const silent = await startSilentServer();
    try {
      const h = harness();
      h.pool.connectTimeoutMs = 200;
      await putServer(h.store, null, 'linear', {
        ...LINEAR,
        url: silent.url,
        movedFrom: [COPY],
      });
      await h.runtime.check(null, 'linear');
      h.pool.connectTimeoutMs = 10_000;
      const tries = vi.spyOn(
        h.runtime as unknown as { runCheck: () => Promise<void> },
        'runCheck',
      );

      for (const runId of ['run-1', 'run-2', 'run-1']) {
        const started = Date.now();
        await h.gateway.forTurn(turnOf({ runId }));
        expect(Date.now() - started).toBeLessThan(1_000);
      }
      // One try is out at a time, so the three turns share it.
      expect(tries).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(silent.requests()).toHaveLength(2));
    } finally {
      await silent.close();
    }
  });

  it('tries such a server behind the turn, and the next turn takes what it answered', async () => {
    const offers: LoopbackMcpOffers = { tools: ['echo'], delayMs: 1_000 };
    const live = await serve(offers);
    const h = harness();
    h.pool.connectTimeoutMs = 100;
    await putServer(h.store, null, 'linear', {
      ...LINEAR,
      url: live.url,
      movedFrom: [COPY],
    });
    await h.runtime.check(null, 'linear');
    h.pool.connectTimeoutMs = 10_000;
    offers.delayMs = 500;

    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      cliOff: [],
      notes: [expect.objectContaining({ server: 'linear' })],
    });

    await h.runtime.checkEnded(mcpServerId(null, 'linear'));
    expect(await h.gateway.forTurn(turnOf())).toMatchObject({
      cliOff: ['linear'],
      notes: [],
    });
  });

  it('does not wait on a server that was silent in the last launch', async () => {
    const silent = await startSilentServer();
    try {
      const launch = {
        root: tempDir('mcp-gateway-root-'),
        lists: tempDir('mcp-gateway-lists-'),
      };
      const before = harness({}, launch);
      before.pool.connectTimeoutMs = 200;
      await putServer(before.store, null, 'linear', {
        ...LINEAR,
        url: silent.url,
        movedFrom: [COPY],
      });
      await before.runtime.check(null, 'linear');
      await before.lists.flushed();
      const after = harness({}, launch);

      const started = Date.now();
      expect((await after.gateway.forTurn(turnOf())).notes).toEqual([
        expect.objectContaining({ server: 'linear', copy: 'linear' }),
      ]);
      expect(Date.now() - started).toBeLessThan(1_000);
    } finally {
      await silent.close();
    }
  });

  it.each([
    ['one no check is under way for', false],
    ['one a Move is checking', true],
  ])(
    'holds a turn only briefly on a silent server nothing is known of, %s',
    async (_, moveChecks) => {
      const silent = await startSilentServer();
      try {
        const h = harness();
        await putServer(h.store, null, 'linear', {
          ...LINEAR,
          url: silent.url,
          movedFrom: [COPY],
        });
        if (moveChecks) {
          void h.runtime.check(null, 'linear');
        }

        const started = Date.now();
        expect(await h.gateway.forTurn(turnOf())).toMatchObject({
          servers: ['linear'],
          cliOff: [],
          notes: [],
        });
        expect(Date.now() - started).toBeLessThan(1_000);
      } finally {
        await silent.close();
      }
    },
  );
});

/** From here on every `setTimeout` of 1 ms or more waits for `advance`, which moves the clock and fires the ones that come due, oldest first; `armed` lists those of the lengths named, in the order they were armed. */
function frozenClock(named: readonly number[]): {
  armed: number[];
  advance: (ms: number) => void;
} {
  const armed: number[] = [];
  const pending = new Map<
    ReturnType<typeof setTimeout>,
    { due: number; handler: () => void }
  >();
  const start = Date.now();
  let passed = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => start + passed);
  const real = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(
    (handler: () => void, ms?: number) => {
      if (ms === undefined || ms < 1) {
        return real(handler, ms);
      }
      if (named.includes(ms)) {
        armed.push(ms);
      }
      const handle = real(() => undefined, 0);
      pending.set(handle, { due: passed + ms, handler });
      return handle;
    },
  );
  vi.spyOn(globalThis, 'clearTimeout').mockImplementation((handle) => {
    pending.delete(handle as ReturnType<typeof setTimeout>);
    realClear(handle);
  });
  return {
    armed,
    advance: (ms) => {
      const target = passed + ms;
      for (;;) {
        const next = [...pending.entries()]
          .filter(([, timer]) => timer.due <= target)
          .sort(([, a], [, b]) => a.due - b.due)[0];
        if (next === undefined) {
          break;
        }
        pending.delete(next[0]);
        passed = Math.max(passed, next[1].due);
        next[1].handler();
      }
      passed = target;
    },
  };
}

describe('McpGatewayService.tools', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('keeps the tools a server listed last once it stops answering, and a call to it says why', async () => {
    const port = await freePort();
    const live = await serve({ tools: ['echo', 'add'], port });
    const h = harness();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());
    const names = async () =>
      (
        await h.gateway.tools(
          'run-1',
          'member-1',
          'linear',
          async (client) => (await client.listTools()).tools,
        )
      )?.value.map((tool) => tool.name);
    expect(await names()).toEqual(['echo', 'add']);

    await live.close();

    expect(await names()).toEqual(['echo', 'add']);
    const call = h.gateway.use('run-1', 'member-1', 'linear', (client) =>
      client.callTool({ name: 'echo', arguments: {} }),
    );
    await expect(call).rejects.toBeInstanceOf(McpServerUnreachableError);
    await expect(call).rejects.toThrow(
      `Connection refused — 127.0.0.1:${port}`,
    );
  });

  it.each([
    [
      'a 401',
      { status: 401 as const },
      'Not authorized (HTTP 401)',
      McpServerUnreachableError,
    ],
    [
      'a 403',
      { status: 403 as const },
      'Access refused (HTTP 403)',
      RequestRefusedError,
    ],
    [
      'a 403 asking for a wider scope',
      {
        status: 403 as const,
        wwwAuthenticate: 'Bearer error="insufficient_scope", scope="write"',
      },
      'Access refused (HTTP 403)',
      RequestRefusedError,
    ],
  ])(
    'says why a call refused with %s failed',
    async (_case, refusal, reason, kind) => {
      const live = await serve({ tools: ['save'], refusesCalls: refusal });
      const h = harness();
      await putServer(h.store, null, 'linear', {
        kind: 'remote',
        url: live.url,
        transport: 'streamable-http',
      });
      await h.gateway.forTurn(turnOf());

      const call = h.gateway.use('run-1', 'member-1', 'linear', (client) =>
        callRegistryTool(client, { name: 'save', arguments: {} }),
      );

      await expect(call).rejects.toBeInstanceOf(kind);
      await expect(call).rejects.toThrow(reason);
    },
  );

  it('keeps a server that answered 429 ready and its connection, and lists what it gave last', async () => {
    const offers: LoopbackMcpOffers = { tools: ['echo'] };
    const live = await serve(offers);
    const h = harness();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());
    const names = async () =>
      (
        await h.gateway.tools(
          'run-1',
          'member-1',
          'linear',
          async (client) => (await client.listTools()).tools,
        )
      )?.value.map((tool) => tool.name);
    expect(await names()).toEqual(['echo']);
    const connects = live.connects();

    offers.refusesCalls = { status: 429, method: 'tools/list' };
    expect(await names()).toEqual(['echo']);
    offers.refusesCalls = { status: 429 };
    const call = h.gateway.use('run-1', 'member-1', 'linear', (client) =>
      callRegistryTool(client, { name: 'echo', arguments: {} }),
    );

    await expect(call).rejects.toBeInstanceOf(RateLimitedError);
    await expect(call).rejects.toThrow('Too many requests (HTTP 429)');
    offers.refusesCalls = undefined;
    expect(await names()).toEqual(['echo']);
    expect(live.connects()).toBe(connects);
  });

  it('keeps a server that refused one tool with a 403 ready, with its connection and the calls under way on it', async () => {
    const live = await serve({
      tools: ['save', 'echo'],
      refusesCalls: { status: 403, tool: 'save' },
    });
    const h = harness();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.runtime.check(null, 'linear');
    await h.gateway.forTurn(turnOf());
    const connects = live.connects();
    let refused = (): void => {};
    const afterRefusal = new Promise<void>((resolve) => {
      refused = resolve;
    });

    const underWay = h.gateway.use('run-1', 'member-1', 'linear', (client) =>
      afterRefusal.then(() =>
        callRegistryTool(client, { name: 'echo', arguments: {} }),
      ),
    );
    await expect(
      h.gateway.use('run-1', 'member-1', 'linear', (client) =>
        callRegistryTool(client, { name: 'save', arguments: {} }),
      ),
    ).rejects.toThrow('Access refused (HTTP 403)');
    refused();

    expect((await underWay)?.value.isError).not.toBe(true);
    expect(h.pool.lastOutcome('global/linear')).toMatchObject({
      ok: true,
      error: null,
    });
    expect(live.connects()).toBe(connects);
  });

  it.each([
    ['a tool call a 401', { status: 401 as const }, 'tools/call', true],
    ['its tools list a 403', { status: 403 as const }, 'tools/list', false],
  ])(
    'marks a server failed that answered %s',
    async (_case, refusal, method, unauthorized) => {
      const live = await serve({
        tools: ['save'],
        refusesCalls: {
          ...refusal,
          method: method as 'tools/call' | 'tools/list',
        },
      });
      const h = harness();
      await putServer(h.store, null, 'linear', {
        kind: 'remote',
        url: live.url,
        transport: 'streamable-http',
      });
      await h.gateway.forTurn(turnOf());

      await h.gateway
        .use('run-1', 'member-1', 'linear', async (client) => {
          await client.listTools();
          return callRegistryTool(client, { name: 'save', arguments: {} });
        })
        .catch(() => undefined);

      expect(h.pool.lastOutcome('global/linear')).toMatchObject({
        ok: false,
        unauthorized,
      });
    },
  );

  it('lists nothing for a server never reached that cannot be reached', async () => {
    const h = harness();
    const url = await unreachableUrl();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());

    await expect(
      h.gateway.tools(
        'run-1',
        'member-1',
        'linear',
        async (client) => (await client.listTools()).tools,
      ),
    ).resolves.toEqual({ value: [] });
  });

  it('answers a slow server with the list it gave last within the wait, and keeps listing behind the answer', async () => {
    const offers = { tools: ['echo', 'add'], delayMs: 0 };
    const live = await serve(offers);
    const h = harness();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());
    const names = async (waitMs?: number) =>
      (
        await h.gateway.tools(
          'run-1',
          'member-1',
          'linear',
          async (client) => (await client.listTools()).tools,
          waitMs,
        )
      )?.value.map((tool) => tool.name);
    expect(await names()).toEqual(['echo', 'add']);

    offers.delayMs = 3_000;
    const started = Date.now();
    expect(await names(200)).toEqual(['echo', 'add']);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('answers a hidden list at once, without waiting on a server that never answers, and still tries to reach it', async () => {
    const silent = await startSilentServer();
    const h = harness();
    h.pool.connectTimeoutMs = 2_000;
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: silent.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());
    const started = Date.now();

    const listed = await h.gateway.tools(
      'run-1',
      'member-1',
      'linear',
      async (client) => (await client.listTools()).tools,
      0,
    );

    expect(listed).toEqual({ value: [] });
    expect(Date.now() - started).toBeLessThan(500);
    await vi.waitFor(() => expect(silent.requests()).toContain('POST'));
    await silent.close();
  });

  it('does not wait at all on a server whose last connection failed', async () => {
    const silent = await startSilentServer();
    const h = harness();
    h.pool.connectTimeoutMs = 200;
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: silent.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());
    const list = (waitMs: number) =>
      h.gateway.tools(
        'run-1',
        'member-1',
        'linear',
        async (client) => (await client.listTools()).tools,
        waitMs,
      );
    await list(50);
    await vi.waitFor(() =>
      expect(h.pool.lastOutcome('global/linear')?.ok).toBe(false),
    );
    const started = Date.now();

    expect(await list(5_000)).toEqual({ value: [] });
    expect(Date.now() - started).toBeLessThan(150);
    await silent.close();
  });

  it('answers a start-up list other than tools with its empty value when the server stays silent past the wait', async () => {
    const silent = await startSilentServer();
    const h = harness();
    h.pool.connectTimeoutMs = 5_000;
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: silent.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());
    h.gateway.firstListWaitMs = 0;
    const started = Date.now();

    const listed = await h.gateway.list(
      'run-1',
      'member-1',
      'linear',
      'prompts',
      (client) => client.listPrompts(),
      { prompts: [] },
      200,
    );

    expect(listed).toEqual({ value: { prompts: [] } });
    expect(Date.now() - started).toBeLessThan(1_000);
    await silent.close();
  });

  it('answers a start-up list other than tools from the server when it answers within the wait', async () => {
    const live = await serve({ tools: ['echo'], delayMs: 0 });
    const h = harness();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());

    const listed = await h.gateway.list(
      'run-1',
      'member-1',
      'linear',
      null,
      async (client) => (await client.listTools()).tools.map((t) => t.name),
      [] as string[],
    );

    expect(listed).toEqual({ value: ['echo'] });
  });

  it('answers a slow server with the lists it gave before the daemon started again', async () => {
    const offers = { tools: ['echo', 'add'], prompts: ['brief'], delayMs: 0 };
    const live = await serve(offers);
    const launch = {
      root: tempDir('mcp-gateway-root-'),
      lists: tempDir('mcp-gateway-lists-'),
    };
    const before = harness({}, launch);
    await putServer(before.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await before.gateway.forTurn(turnOf());
    const toolsOf = (h: Harness) =>
      h.gateway.tools(
        'run-1',
        'member-1',
        'linear',
        async (client) => (await client.listTools()).tools,
        200,
      );
    const promptsOf = (h: Harness) =>
      h.gateway.list(
        'run-1',
        'member-1',
        'linear',
        'prompts',
        (client) => client.listPrompts(),
        { prompts: [] },
        200,
      );
    await toolsOf(before);
    await promptsOf(before);
    await before.lists.flushed();

    offers.delayMs = 3_000;
    const after = harness({}, launch);
    await after.gateway.forTurn(turnOf());
    const started = Date.now();

    expect((await toolsOf(after))?.value.map((tool) => tool.name)).toEqual([
      'echo',
      'add',
    ]);
    expect(
      (await promptsOf(after))?.value.prompts.map((prompt) => prompt.name),
    ).toEqual(['brief']);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('waits past the usual wait for a server it knows no list of, so its first list is not empty', async () => {
    const live = await serve({ tools: ['echo'], delayMs: 400 });
    const h = harness();
    h.gateway.firstListWaitMs = 5_000;
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());

    const listed = await h.gateway.tools(
      'run-1',
      'member-1',
      'linear',
      async (client) => (await client.listTools()).tools,
      200,
    );

    expect(listed?.value.map((tool) => tool.name)).toEqual(['echo']);
  });

  it('gives a server it knows no list of its long wait only once', async () => {
    const live = await serve({ tools: ['echo'], delayMs: 60_000 });
    const h = harness();
    h.gateway.firstListWaitMs = 4_321;
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());
    const { armed, advance } = frozenClock([4_321, 1_234]);
    const list = () =>
      h.gateway.tools(
        'run-1',
        'member-1',
        'linear',
        async (client) => (await client.listTools()).tools,
        1_234,
      );
    const listedAfter = async (waitsArmed: number, wait: number) => {
      let delivered = false;
      const listed = list().then((value) => {
        delivered = true;
        return value;
      });
      await vi.waitFor(() => expect(armed).toHaveLength(waitsArmed));
      advance(wait - 1);
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      expect(delivered).toBe(false);
      advance(1);
      return listed;
    };

    expect(await listedAfter(1, 4_321)).toEqual({ value: [] });
    expect(await listedAfter(2, 1_234)).toEqual({ value: [] });

    expect(armed).toEqual([4_321, 1_234]);
  });

  it('serves no list a server gave under a file that has changed since', async () => {
    const live = await serve({ tools: ['echo'], delayMs: 0 });
    const h = harness();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());
    const list = () =>
      h.gateway.tools(
        'run-1',
        'member-1',
        'linear',
        async (client) => (await client.listTools()).tools,
        0,
      );
    await list();
    await vi.waitFor(async () =>
      expect((await list())?.value.map((tool) => tool.name)).toEqual(['echo']),
    );

    await rewriteServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'sse',
    });
    await h.gateway.forTurn(turnOf());

    expect(await list()).toEqual({ value: [] });
  });

  it('still runs a tool in code mode on a server whose list came too late to show', async () => {
    const offers = { tools: ['echo'], delayMs: 300 };
    const live = await serve(offers);
    const h = harness();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf());

    expect(
      await h.gateway.tools(
        'run-1',
        'member-1',
        'linear',
        async (client) => (await client.listTools()).tools,
        0,
      ),
    ).toEqual({ value: [] });
    const called = await h.gateway.use(
      'run-1',
      'member-1',
      'linear',
      (client) => client.callTool({ name: 'echo', arguments: {} }),
    );

    expect(called?.value.content).toEqual([{ type: 'text', text: 'echo' }]);
  });
});

describe('McpGatewayService.tools — a command server in several folders', () => {
  const NAMES = ['ping', 'read_env', 'read_cwd'];

  /** A harness holding one command server, `stdio`, and spies on the processes it starts and stops. */
  async function withStdioServer(
    script: (dir: string) => string = writeStdioServerScript,
    launch?: { root: string; lists: string },
  ) {
    const h = harness({}, launch);
    h.pool.listLingerMs = 30;
    await putServer(h.store, null, 'stdio', {
      kind: 'command',
      command: process.execPath,
      args: [script(tempDir('mcp-gateway-stdio-'))],
      env: STDIO_SERVER_ENV,
    });
    return {
      h,
      start: vi.spyOn(McpServerProcesses.prototype, 'start'),
      stop: vi.spyOn(McpServerProcesses.prototype, 'stop'),
    };
  }

  const listIn = async (h: Harness, runId: string) => {
    const listed = await h.gateway.tools(
      runId,
      'member-1',
      'stdio',
      async (client) => (await client.listTools()).tools,
    );
    return listed === null
      ? null
      : { value: listed.value.map((tool) => tool.name) };
  };

  const turnIn = (h: Harness, runId: string, folder: string) =>
    h.gateway.forTurn(turnOf({ runId, cwd: folder }));

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows each folder the list its own process gives, and reads a folder once', async () => {
    const { h, start, stop } = await withStdioServer(writeCwdToolServerScript);
    const folderA = tempDir('mcp-gateway-folder-a-');
    const folderB = tempDir('mcp-gateway-folder-b-');
    await turnIn(h, 'run-a', folderA);
    await turnIn(h, 'run-b', folderB);

    expect((await listIn(h, 'run-a'))?.value).toEqual([
      `task_of_${basename(folderA)}`,
    ]);
    expect((await listIn(h, 'run-b'))?.value).toEqual([
      `task_of_${basename(folderB)}`,
    ]);
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(2));
    start.mockClear();

    expect((await listIn(h, 'run-a'))?.value).toEqual([
      `task_of_${basename(folderA)}`,
    ]);
    expect((await listIn(h, 'run-b'))?.value).toEqual([
      `task_of_${basename(folderB)}`,
    ]);
    expect(start).not.toHaveBeenCalled();
  });

  it('closes the client of a folder that only had its list read, and keeps the one a call opened', async () => {
    const { h, start, stop } = await withStdioServer();
    const folderA = tempDir('mcp-gateway-folder-a-');
    const folderB = tempDir('mcp-gateway-folder-b-');
    await turnIn(h, 'run-a', folderA);
    await turnIn(h, 'run-b', folderB);

    expect((await listIn(h, 'run-a'))?.value).toEqual(NAMES);
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    expect(start.mock.calls[0]?.[0].folder).toBe(folderA);

    const called = await h.gateway.use('run-b', 'member-1', 'stdio', (client) =>
      client.callTool({ name: 'read_cwd', arguments: {} }),
    );
    expect(JSON.stringify(called?.value.content)).toContain(
      realpathSync(folderB),
    );
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    expect(start).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('reads a folder again once its list is older than the idle window', async () => {
    const { h, start, stop } = await withStdioServer();
    const folder = tempDir('mcp-gateway-folder-a-');
    await turnIn(h, 'run-a', folder);
    const frozen = Date.now();
    let skewMs = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => frozen + skewMs);

    await listIn(h, 'run-a');
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    skewMs = h.pool.idleWindowMs - 1_000;
    await listIn(h, 'run-a');
    expect(start).toHaveBeenCalledTimes(1);

    skewMs = h.pool.idleWindowMs + 1_000;
    await listIn(h, 'run-a');

    expect(start).toHaveBeenCalledTimes(2);
  });

  it('lists again through a client already open in the folder', async () => {
    const { h, start } = await withStdioServer(writeCountedListServerScript);
    h.pool.listLingerMs = h.pool.idleWindowMs;
    const folder = tempDir('mcp-gateway-folder-a-');
    await turnIn(h, 'run-a', folder);
    expect((await listIn(h, 'run-a'))?.value).toEqual(['list_1']);
    await h.gateway.use('run-a', 'member-1', 'stdio', async () => undefined);
    const uses = vi.spyOn(McpClientPool.prototype, 'use');

    expect((await listIn(h, 'run-a'))?.value).toEqual(['list_2']);

    await vi.waitFor(() => expect(uses).toHaveBeenCalledTimes(1));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('reads every folder again after the app starts again', async () => {
    const launch = {
      root: tempDir('mcp-gateway-root-'),
      lists: tempDir('mcp-gateway-lists-'),
    };
    const first = await withStdioServer(writeStdioServerScript, launch);
    const folder = tempDir('mcp-gateway-folder-a-');
    await turnIn(first.h, 'run-a', folder);
    await listIn(first.h, 'run-a');
    await first.h.lists.flushed();
    first.start.mockClear();

    const after = harness({}, launch);
    await turnIn(after, 'run-b', folder);
    expect((await listIn(after, 'run-b'))?.value).toEqual(NAMES);

    await vi.waitFor(() => expect(first.start).toHaveBeenCalledTimes(1));
  });

  it('names the connection each call was served by, and marks only the first call of each agent after the process was started again', async () => {
    const { h, start } = await withStdioServer();
    const folder = tempDir('mcp-gateway-folder-a-');
    await turnIn(h, 'run-a', folder);
    await h.gateway.forTurn(
      turnOf({ runId: 'run-a', memberId: 'member-2', cwd: folder }),
    );
    const ping = (memberId = 'member-1') =>
      h.gateway.use('run-a', memberId, 'stdio', (client) =>
        client.callTool({ name: 'ping', arguments: {} }),
      );

    expect((await ping())?.session).toEqual({ generation: 1, changed: false });
    expect((await ping())?.session).toEqual({ generation: 1, changed: false });
    const child = start.mock.results.at(-1)?.value as ChildProcess;
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
    await expect(ping()).rejects.toThrow();

    expect((await ping())?.session).toEqual({ generation: 2, changed: true });
    expect((await ping())?.session).toEqual({ generation: 2, changed: false });
    expect((await ping('member-2'))?.session).toEqual({
      generation: 2,
      changed: false,
    });
  });

  it('reads the list again when the last connection to the server failed', async () => {
    const { h, start, stop } = await withStdioServer();
    const folder = tempDir('mcp-gateway-folder-a-');
    await turnIn(h, 'run-a', folder);
    await listIn(h, 'run-a');
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    const launch = await h.runtime.launch(null, 'stdio', folder);
    vi.spyOn(h.pool, 'lastOutcome').mockReturnValue({
      revision: launch.revision,
      definition: launch.definition,
      ok: false,
      at: new Date().toISOString(),
      error: 'down',
      unauthorized: false,
    });
    start.mockClear();

    await listIn(h, 'run-a');

    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  });
});

describe('McpGatewayService.use', () => {
  it('returns null for a name no turn of the member was offered', async () => {
    const live = await serve({ tools: ['echo'] });
    const h = harness();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });

    expect(await toolNamesVia(h, 'linear')).toBeNull();

    await h.gateway.forTurn(turnOf({ memberDisabled: ['global/linear'] }));
    expect(await toolNamesVia(h, 'linear')).toBeNull();
  });

  it("keeps each member's offer to that member", async () => {
    const live = await serve({ tools: ['echo'] });
    const h = harness();
    await putServer(h.store, null, 'linear', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.gateway.forTurn(turnOf({ memberId: 'member-1' }));
    await h.gateway.forTurn(
      turnOf({ memberId: 'member-2', memberDisabled: ['global/linear'] }),
    );

    expect(await toolNamesVia(h, 'linear', 'member-1')).toEqual({
      value: ['echo'],
    });
    expect(await toolNamesVia(h, 'linear', 'member-2')).toBeNull();
  });
});
