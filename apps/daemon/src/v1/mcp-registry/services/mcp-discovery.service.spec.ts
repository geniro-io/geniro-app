import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import type {
  AgentMcpServerSource,
  AgentMcpServerSources,
} from '../../agents/adapters/adapter.types';
import type { AgentMcpServer } from '../../agents/adapters/adapter.types';
import type { AgentAdapter } from '../../agents/adapters/agent-adapter';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentMcpService } from '../../agents/services/agent-mcp.service';
import type { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { AgentKind } from '../../runs/runs.types';
import { McpServerFileSchema } from '../mcp-registry.types';
import { discoveredKeyOf } from '../utils/mcp-cli-definition';
import { mcpServerFileText } from '../utils/mcp-server-file';
import { McpDiscoveryService } from './mcp-discovery.service';
import { mcpServerId, McpServerStoreService } from './mcp-server-store.service';

type SourcesRead = (input: {
  configDir: string | null;
  folders: readonly string[];
}) => Promise<AgentMcpServerSources>;

function answer(
  sources: AgentMcpServerSource[],
  unavailableReason: string | null = null,
  unreadable: AgentMcpServerSources['unreadable'] = [],
): Promise<AgentMcpServerSources> {
  return Promise.resolve({ sources, unavailableReason, unreadable });
}

function source(
  scope: AgentMcpServerSource['scope'],
  folder: string | null,
  name: string,
  definition: Record<string, unknown>,
  file: string,
): AgentMcpServerSource {
  return { scope, folder, name, definition, file };
}

function fakeAdapter(read: SourcesRead, catalogClient = false): AgentAdapter {
  return {
    readMcpServerSources: read,
    getConfig: () => ({
      identity: { displayName: catalogClient ? 'Claude' : 'Cursor' },
      mcp: {
        catalogClient,
        accountConnectorPrefix: catalogClient ? 'claude.ai ' : null,
      },
    }),
  } as unknown as AgentAdapter;
}

type ConnectorsOf = AgentMcpService['accountConnectorsOf'];

function fakeAgentMcp(
  connectorsOf: ConnectorsOf = () => Promise.resolve([]),
): AgentMcpService {
  return { accountConnectorsOf: connectorsOf } as unknown as AgentMcpService;
}

function connector(name: string, url: string): AgentMcpServer {
  return {
    name,
    target: url,
    transport: 'http',
    status: 'connected',
    detail: null,
  };
}

function discoveryOf(
  adapters: AgentAdapterRegistry,
  projects: ProjectDao,
  store: McpServerStoreService,
  settings: AppSettingsSnapshotService,
  agentMcp: AgentMcpService = fakeAgentMcp(),
): McpDiscoveryService {
  return new McpDiscoveryService(adapters, projects, store, settings, agentMcp);
}

function fakeRegistry(
  adapters: Partial<Record<AgentKind, AgentAdapter>>,
): AgentAdapterRegistry {
  return {
    all: () =>
      new Map(Object.entries(adapters)) as ReadonlyMap<AgentKind, AgentAdapter>,
    for: (kind: AgentKind) => adapters[kind],
  } as unknown as AgentAdapterRegistry;
}

function fakeProjects(
  projects: { id: string; name: string; folder: string }[],
): ProjectDao {
  return { listAll: () => Promise.resolve(projects) } as unknown as ProjectDao;
}

function fakeSettings(
  configProfiles: { agent: AgentKind; dir: string; name: string }[],
): AppSettingsSnapshotService {
  return {
    read: () => ({ settings: { configProfiles } }),
  } as unknown as AppSettingsSnapshotService;
}

function registryFile(
  name: string,
  movedFrom?: Record<string, unknown>[],
): string {
  return mcpServerFileText(
    McpServerFileSchema.parse({
      name,
      kind: 'remote',
      url: 'https://mcp.linear.app/mcp',
      ...(movedFrom === undefined ? {} : { movedFrom }),
    }),
  );
}

describe('McpDiscoveryService', () => {
  it('lists one candidate per project folder for a URL two folders define, each in its own project', async () => {
    const folderA = tempDir('mcp-folder-a-');
    const folderB = tempDir('mcp-folder-b-');
    const claude = fakeAdapter(() =>
      answer([
        source(
          'project',
          folderA,
          'linear',
          { type: 'http', url: 'https://mcp.linear.app/mcp' },
          join(folderA, '.mcp.json'),
        ),
        source(
          'project',
          folderB,
          'linear',
          { type: 'http', url: 'https://mcp.linear.app/mcp' },
          join(folderB, '.mcp.json'),
        ),
      ]),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([
        { id: 'p-a', name: 'Alpha', folder: folderA },
        { id: 'p-b', name: 'Beta', folder: folderB },
      ]),
      store,
      fakeSettings([]),
    );

    const { candidates } = await discovery.candidates([]);
    const byProject = new Map(candidates.map((c) => [c.projectId, c]));

    expect(candidates).toHaveLength(2);
    expect(byProject.get('p-a')).toMatchObject({
      name: 'linear',
      destination: 'project',
      folder: folderA,
    });
    expect(byProject.get('p-b')).toMatchObject({
      name: 'linear',
      destination: 'project',
      folder: folderB,
    });
    expect(byProject.get('p-a')?.key).not.toBe(byProject.get('p-b')?.key);

    await store.files('p-a').write(
      'linear',
      registryFile('linear', [
        {
          cli: 'claude',
          profile: null,
          scope: 'project',
          folder: folderA,
          name: 'linear',
        },
      ]),
      { approve: true },
    );
    expect((await discovery.list([])).servers.map((s) => s.folder)).toEqual([
      folderB,
    ]);
  });

  it('keeps one global candidate for a URL the user scope and a project folder both define', async () => {
    const folder = tempDir('mcp-folder-');
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'linear',
          { type: 'http', url: 'https://mcp.linear.app/mcp' },
          '/home/.claude.json',
        ),
        source(
          'project',
          folder,
          'linear',
          { type: 'http', url: 'https://mcp.linear.app/mcp' },
          join(folder, '.mcp.json'),
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([{ id: 'p-a', name: 'Alpha', folder }]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const { candidates } = await discovery.candidates([]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      destination: 'global',
      folder: null,
    });
  });

  it('masks the keys in a candidate’s address and command line, and marks it blocked', async () => {
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'remote-key',
          { type: 'http', url: 'https://u:p@mcp.example.com/mcp?api_key=x' },
          '/home/.claude.json',
        ),
        source(
          'user',
          null,
          'tool',
          { command: 'npx', args: ['tool-mcp', '--token', 'abc'] },
          '/home/.claude.json',
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const { candidates } = await discovery.candidates([]);
    const remote = candidates.find((c) => c.name === 'remote-key');
    const tool = candidates.find((c) => c.name === 'tool');

    expect(remote?.target).not.toContain('u:p');
    expect(remote?.target).not.toContain('api_key=x');
    expect(remote?.blocked).not.toBeNull();
    expect(tool?.target).toBe('npx tool-mcp --token •••');
    expect(tool?.blocked).not.toBeNull();
  });

  it('carries a command path that exists beside its config file as an absolute one, its address kept as written', async () => {
    const dir = tempDir('mcp-command-found-');
    await mkdir(join(dir, 'bin'));
    await writeFile(join(dir, 'bin', 'tool'), '');
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'tool',
          { command: './bin/tool' },
          join(dir, '.claude.json'),
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const { candidates } = await discovery.candidates([]);

    expect(candidates[0]?.definition.resolvedCommand).toBe(
      join(dir, 'bin', 'tool'),
    );
    expect(candidates[0]?.definition.command).toBe('./bin/tool');
    expect(candidates[0]?.key).toBe(
      discoveredKeyOf({ kind: 'command', command: './bin/tool', args: [] }),
    );
    expect(candidates[0]?.blocked).toBeNull();
  });

  it('resolves a relative command against its cwd, itself read from the config file’s folder', async () => {
    const dir = tempDir('mcp-command-cwd-');
    await mkdir(join(dir, 'tools'));
    await writeFile(join(dir, 'tools', 'run'), '');
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'run',
          { command: './run', cwd: 'tools' },
          join(dir, '.claude.json'),
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const { candidates } = await discovery.candidates([]);

    expect(candidates[0]?.definition.resolvedCommand).toBe(
      join(dir, 'tools', 'run'),
    );
  });

  it('leaves a home or variable command path for the CLI to expand', async () => {
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'home',
          { command: '~/bin/nowhere-tool' },
          join(tempDir('mcp-command-home-'), '.claude.json'),
        ),
        source(
          'user',
          null,
          'vars',
          { command: '${HOME}/bin/nowhere-tool' },
          join(tempDir('mcp-command-vars-'), '.claude.json'),
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const { candidates } = await discovery.candidates([]);

    expect(candidates.map((candidate) => candidate.blocked)).toEqual([
      null,
      null,
    ]);
  });

  it('blocks a relative command path with no file on this Mac, and keeps the command as written', async () => {
    const dir = tempDir('mcp-command-missing-');
    const written = './Codex Computer Use.app/Contents/MacOS/Client';
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'computer-use',
          { command: written, args: ['mcp'], cwd: '.' },
          join(dir, 'config.toml'),
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const { candidates } = await discovery.candidates([]);

    expect(candidates[0]?.blocked).toBe(
      `Its command ${written} is not found on this Mac.`,
    );
    expect(candidates[0]?.definition.command).toBe(written);
  });

  it('blocks an absolute command path that is not on this Mac', async () => {
    const dir = tempDir('mcp-command-absolute-');
    const missing = join(dir, 'gone', 'server');
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'gone',
          { command: missing },
          join(dir, '.claude.json'),
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const { candidates } = await discovery.candidates([]);

    expect(candidates[0]?.blocked).toBe(
      `Its command ${missing} is not found on this Mac.`,
    );
  });

  it('never checks a bare command name, which PATH finds at run time', async () => {
    const claude = fakeAdapter(() =>
      answer([
        source('user', null, 'docs', { command: 'npx' }, '/home/.claude.json'),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const { candidates } = await discovery.candidates([]);

    expect(candidates[0]?.blocked).toBeNull();
    expect(candidates[0]?.definition.command).toBe('npx');
  });

  it('gives a copy the same identity as its candidate, so the move that records it finds it', async () => {
    const dir = tempDir('mcp-command-identity-');
    await mkdir(join(dir, 'bin'));
    await writeFile(join(dir, 'bin', 'tool'), '');
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'tool',
          { command: './bin/tool' },
          join(dir, '.claude.json'),
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const { candidates } = await discovery.candidates([]);
    const copies = await discovery.copyIdentities('claude', null, []);

    expect([...copies.values()].map((copy) => copy.identity)).toEqual([
      discoveredKeyOf(candidates[0]!.definition),
    ]);
  });

  it('merges a URL that claude and cursor both define into one candidate with both sources', async () => {
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'linear',
          { type: 'http', url: 'https://mcp.linear.app/mcp' },
          '/home/.claude.json',
        ),
      ]),
    );
    const cursor = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'Linear',
          { url: 'https://mcp.linear.app/mcp/' },
          '/home/.cursor/mcp.json',
        ),
      ]),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    const discovery = discoveryOf(
      fakeRegistry({ claude, 'cursor-agent': cursor }),
      fakeProjects([]),
      store,
      fakeSettings([]),
    );

    const { servers } = await discovery.list([]);

    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({
      name: 'linear',
      kind: 'remote',
      destination: 'global',
    });
    expect(servers[0]?.sources.map((s) => s.cli).sort()).toEqual([
      'claude',
      'cursor-agent',
    ]);
  });

  it('maps a folder source to the project with that folder, a folder with no project to no_project, and user scope to global', async () => {
    const folderA = tempDir('mcp-folder-a-');
    const folderB = tempDir('mcp-folder-b-');
    const cursor = fakeAdapter(() =>
      answer([
        source(
          'project',
          folderA,
          'db',
          { command: 'npx', args: ['-y', 'db-mcp'] },
          join(folderA, '.cursor', 'mcp.json'),
        ),
        source(
          'project',
          folderB,
          'docs',
          { command: 'uvx', args: ['docs-mcp'] },
          join(folderB, '.cursor', 'mcp.json'),
        ),
        source(
          'user',
          null,
          'github',
          { url: 'https://api.githubcopilot.com/mcp/' },
          '/home/.cursor/mcp.json',
        ),
      ]),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    const discovery = discoveryOf(
      fakeRegistry({ 'cursor-agent': cursor }),
      fakeProjects([{ id: 'p-a', name: 'Alpha', folder: folderA }]),
      store,
      fakeSettings([]),
    );

    const byName = new Map(
      (await discovery.list([])).servers.map((s) => [s.name, s]),
    );

    expect(byName.get('db')).toMatchObject({
      destination: 'project',
      projectId: 'p-a',
      projectName: 'Alpha',
    });
    expect(byName.get('docs')).toMatchObject({
      destination: 'no_project',
      projectId: null,
    });
    expect(byName.get('github')).toMatchObject({
      destination: 'global',
      folder: null,
    });
  });

  it('reads only the profiles the request names, besides each CLI default', async () => {
    const reads: (string | null)[] = [];
    const claude = fakeAdapter(({ configDir }) => {
      reads.push(configDir);
      return answer([]);
    });
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([{ agent: 'claude', dir: '/profiles/home', name: 'Home' }]),
    );

    await discovery.candidates([
      { agentKind: 'claude', dir: '/profiles/work' },
    ]);

    expect(reads).toEqual([null, '/profiles/work']);
  });

  it('keeps a server listed while one profile that defines it is not moved, and marks each source', async () => {
    const work = tempDir('mcp-profile-work-');
    const claude = fakeAdapter(({ configDir }) =>
      answer([
        source(
          'user',
          null,
          'linear',
          { type: 'http', url: 'https://mcp.linear.app/mcp' },
          configDir === null
            ? '/home/.claude.json'
            : join(configDir, '.claude.json'),
        ),
      ]),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    await store
      .files(null)
      .write(
        'linear',
        registryFile('linear', [
          { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
        ]),
        { approve: true },
      );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      store,
      fakeSettings([]),
    );

    const { servers } = await discovery.list([
      { agentKind: 'claude', dir: work },
    ]);

    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({ name: 'linear', nameTaken: false });
    expect(servers[0]?.sources.map((s) => [s.profile, s.moved])).toEqual([
      [null, true],
      [work, false],
    ]);
  });

  it('ticks only the named profile’s sources when the list is for one profile, and every profile otherwise', async () => {
    const claude = fakeAdapter(({ configDir }) =>
      answer([
        source(
          'user',
          null,
          'billing',
          { command: 'billing-mcp' },
          configDir === null
            ? '/home/.claude.json'
            : join(configDir, '.claude.json'),
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );
    const ticks = async (
      only: { agentKind: AgentKind; dir: string | null } | null,
    ): Promise<[string | null, boolean][] | undefined> =>
      (
        await discovery.list(
          [{ agentKind: 'claude', dir: '/profiles/work' }],
          only,
        )
      ).servers[0]?.sources.map((s) => [s.profile, s.ticked]);

    expect(await ticks(null)).toEqual([
      [null, true],
      ['/profiles/work', true],
    ]);
    expect(await ticks({ agentKind: 'claude', dir: '/profiles/work' })).toEqual(
      [
        [null, false],
        ['/profiles/work', true],
      ],
    );
  });

  it('reads a profile the request names, as well as the default config', async () => {
    const claude = fakeAdapter(({ configDir }) =>
      answer(
        configDir === null
          ? []
          : [
              source(
                'user',
                null,
                'billing',
                { command: 'billing-mcp' },
                join(configDir, '.claude.json'),
              ),
            ],
      ),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      store,
      fakeSettings([{ agent: 'claude', dir: '/profiles/work', name: 'Work' }]),
    );

    const billing = (
      await discovery.list([{ agentKind: 'claude', dir: '/profiles/work' }])
    ).servers.find((s) => s.name === 'billing');

    expect(billing?.sources).toEqual([
      expect.objectContaining({
        cli: 'claude',
        profile: '/profiles/work',
        profileName: 'Work',
      }),
    ]);
  });

  it('leaves out a candidate whose source a registry file says it was moved from', async () => {
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'linear',
          { type: 'http', url: 'https://mcp.linear.app/mcp' },
          '/home/.claude.json',
        ),
      ]),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    await store
      .files(null)
      .write(
        'linear',
        registryFile('linear', [
          { cli: 'claude', profile: null, scope: 'user', name: 'linear' },
        ]),
        { approve: true },
      );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      store,
      fakeSettings([]),
    );

    expect((await discovery.list([])).servers).toEqual([]);
    const { candidates } = await discovery.candidates([]);
    expect(candidates.find((c) => c.name === 'linear')?.moved).toBe(true);
  });

  it('renames a candidate whose name its destination list already holds under another definition', async () => {
    const folder = tempDir('mcp-folder-a-');
    const cursor = fakeAdapter(() =>
      answer([
        source(
          'project',
          folder,
          'db',
          { command: 'npx', args: ['-y', 'db-mcp'] },
          join(folder, '.cursor', 'mcp.json'),
        ),
      ]),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    await store.files('p-a').write(
      'db',
      mcpServerFileText(
        McpServerFileSchema.parse({
          name: 'db',
          kind: 'command',
          command: 'npx',
        }),
      ),
      { approve: true },
    );
    const discovery = discoveryOf(
      fakeRegistry({ 'cursor-agent': cursor }),
      fakeProjects([{ id: 'p-a', name: 'Alpha', folder }]),
      store,
      fakeSettings([]),
    );

    const [db] = (await discovery.list([])).servers;
    expect(db).toMatchObject({
      name: 'db-cursor-agent',
      renamedFrom: 'db',
      nameTaken: false,
    });
  });

  it('moves a different definition under a name the registry holds, as <name>-<profile>', async () => {
    const claude = fakeAdapter(({ configDir }) =>
      answer(
        configDir === null
          ? []
          : [
              source(
                'user',
                null,
                'context7',
                { type: 'http', url: 'https://context7.example.com/mcp' },
                join(configDir, '.claude.json'),
              ),
            ],
      ),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    await store
      .files(null)
      .write('context7', registryFile('context7'), { approve: true });
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      store,
      fakeSettings([{ agent: 'claude', dir: '/profiles/work', name: 'Work' }]),
    );

    const [context7] = (
      await discovery.list([{ agentKind: 'claude', dir: '/profiles/work' }])
    ).servers;
    expect(context7).toMatchObject({
      name: 'context7-work',
      renamedFrom: 'context7',
      nameTaken: false,
    });
  });

  it('numbers the new name past one the registry already holds', async () => {
    const claude = fakeAdapter(({ configDir }) =>
      answer(
        configDir === null
          ? []
          : [
              source(
                'user',
                null,
                'context7',
                { type: 'http', url: 'https://context7.example.com/mcp' },
                join(configDir, '.claude.json'),
              ),
            ],
      ),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    await store
      .files(null)
      .write('context7', registryFile('context7'), { approve: true });
    await store
      .files(null)
      .write('context7-work', registryFile('context7-work'), { approve: true });
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      store,
      fakeSettings([{ agent: 'claude', dir: '/profiles/work', name: 'Work' }]),
    );

    const [context7] = (
      await discovery.list([{ agentKind: 'claude', dir: '/profiles/work' }])
    ).servers;
    expect(context7).toMatchObject({
      name: 'context7-work-2',
      renamedFrom: 'context7',
    });
  });

  it('keeps the name of a definition the registry already holds, as in Geniro', async () => {
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'context7',
          { type: 'http', url: 'https://mcp.linear.app/mcp' },
          '/home/.claude.json',
        ),
      ]),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    await store
      .files(null)
      .write('context7', registryFile('context7'), { approve: true });
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      store,
      fakeSettings([]),
    );

    const [context7] = (await discovery.list([])).servers;
    expect(context7).toMatchObject({
      name: 'context7',
      inGeniro: mcpServerId(null, 'context7'),
      nameTaken: false,
      renamedFrom: null,
    });
  });

  it('lists a CLI it cannot read with the reason, and carries on with the others', async () => {
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'linear',
          { url: 'https://mcp.linear.app/mcp' },
          '/home/.claude.json',
        ),
      ]),
    );
    const grok = fakeAdapter(() =>
      answer([], "Geniro does not read grok's MCP configuration"),
    );
    const cursor = fakeAdapter(() => Promise.reject(new Error('boom')));
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    const discovery = discoveryOf(
      fakeRegistry({ claude, grok, 'cursor-agent': cursor }),
      fakeProjects([]),
      store,
      fakeSettings([]),
    );

    const listed = await discovery.list([]);

    expect(listed.servers.map((s) => s.name)).toEqual(['linear']);
    expect(listed.unreadable).toEqual(
      expect.arrayContaining([
        {
          cli: 'grok',
          file: null,
          reason: "Geniro does not read grok's MCP configuration",
        },
        expect.objectContaining({
          cli: 'cursor-agent',
          reason: expect.stringContaining('boom'),
        }),
      ]),
    );
    expect(listed.unreadable.map((u) => u.cli)).not.toContain('claude');
  });

  it('lists a config file that does not parse, once across profiles, and keeps every other server', async () => {
    const broken = '/home/.cursor/mcp.json';
    const claude = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'linear',
          { url: 'https://mcp.linear.app/mcp' },
          '/home/.claude.json',
        ),
      ]),
    );
    const cursor = fakeAdapter(() =>
      answer(
        [
          source(
            'project',
            '/work/app',
            'docs',
            { command: 'uvx' },
            '/work/app/.cursor/mcp.json',
          ),
        ],
        null,
        [{ file: broken, reason: 'not valid JSON (Unexpected end)' }],
      ),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude, 'cursor-agent': cursor }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const listed = await discovery.list([
      { agentKind: 'cursor-agent', dir: '/profiles/work' },
    ]);

    expect(listed.servers.map((s) => s.name).sort()).toEqual([
      'docs',
      'linear',
    ]);
    expect(listed.unreadable).toEqual([
      {
        cli: 'cursor-agent',
        file: broken,
        reason: `cursor-agent could not read ${broken}: not valid JSON (Unexpected end). Its servers there are not listed.`,
      },
    ]);
  });

  it('labels a remote server with no key OAuth only when a CLI’s sign-in record names it', async () => {
    const claude = fakeAdapter(() =>
      answer([
        {
          ...source(
            'user',
            null,
            'notion',
            { url: 'https://mcp.notion.com/mcp' },
            '/home/.claude.json',
          ),
          needsSignIn: true,
        },
        source(
          'user',
          null,
          'docs',
          { url: 'https://docs.example.com/mcp' },
          '/home/.claude.json',
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const bySignIn = Object.fromEntries(
      (await discovery.list([])).servers.map((s) => [s.name, s.signIn]),
    );

    expect(bySignIn).toEqual({ notion: 'oauth', docs: 'unknown' });
  });

  it('lists a catalog-only server as kept by the CLI the host admits, ticked there only', async () => {
    const slack = { type: 'http', url: 'https://mcp.slack.com/mcp' };
    const claude = fakeAdapter(
      () =>
        answer([source('user', null, 'slack', slack, '/home/.claude.json')]),
      true,
    );
    const cursor = fakeAdapter(() =>
      answer([source('user', null, 'slack', slack, '/home/.cursor/mcp.json')]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude, 'cursor-agent': cursor }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const [found] = (await discovery.candidates([])).candidates;

    expect(found).toMatchObject({ heldBy: 'claude', blocked: null });
    expect(found?.sources.map((entry) => [entry.cli, entry.ticked])).toEqual(
      expect.arrayContaining([
        ['claude', true],
        ['cursor-agent', false],
      ]),
    );
  });

  it('keeps blocking a catalog-only server only a CLI outside the host’s catalog defines', async () => {
    const cursor = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'slack',
          { type: 'http', url: 'https://mcp.slack.com/mcp' },
          '/home/.cursor/mcp.json',
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ 'cursor-agent': cursor }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const [found] = (await discovery.candidates([])).candidates;

    expect(found?.heldBy).toBeNull();
    expect(found?.blocked).not.toBeNull();
  });

  it('offers the user’s Cursor copy and Claude’s account connectors of a catalog-only host as one server kept in Claude', async () => {
    const slackUrl = 'https://mcp.slack.com/mcp';
    const claude = fakeAdapter(() => answer([]), true);
    const cursor = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'slack',
          { type: 'http', url: slackUrl },
          '/home/.cursor/mcp.json',
        ),
      ]),
    );
    const asked: (string | null)[] = [];
    const discovery = discoveryOf(
      fakeRegistry({ claude, 'cursor-agent': cursor }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([{ agent: 'claude', dir: '/profiles/work', name: 'Work' }]),
      fakeAgentMcp((_agent, dir) => {
        asked.push(dir);
        return Promise.resolve([
          connector('claude.ai Slack', slackUrl),
          connector('claude.ai Figma', 'https://mcp.figma.com/mcp'),
          connector('claude.ai Linear', 'https://mcp.linear.app/mcp'),
        ]);
      }),
    );

    const { candidates } = await discovery.candidates([
      { agentKind: 'claude', dir: '/profiles/work' },
    ]);

    expect(asked.sort()).toEqual(['/profiles/work', null].sort());
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      name: 'slack',
      heldBy: 'claude',
      blocked: null,
      destination: 'global',
    });
    expect(
      candidates[0]?.sources.map((entry) => [
        entry.cli,
        entry.scope,
        entry.name,
        entry.profile,
        entry.ticked,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['cursor-agent', 'user', 'slack', null, false],
        ['claude', 'connector', 'claude.ai Slack', null, true],
        ['claude', 'connector', 'claude.ai Slack', '/profiles/work', true],
      ]),
    );
  });

  it('asks for no account connectors while no catalog-only server is found', async () => {
    const claude = fakeAdapter(
      () =>
        answer([
          source(
            'user',
            null,
            'linear',
            { url: 'https://mcp.linear.app/mcp' },
            '/home/.claude.json',
          ),
        ]),
      true,
    );
    let asked = 0;
    const discovery = discoveryOf(
      fakeRegistry({ claude }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
      fakeAgentMcp(() => {
        asked += 1;
        return Promise.resolve([]);
      }),
    );

    await discovery.candidates([]);

    expect(asked).toBe(0);
  });

  it('says how to have a catalog-only server listed when Claude keeps no copy of it', async () => {
    const claude = fakeAdapter(() => answer([]), true);
    const cursor = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'figma',
          { type: 'http', url: 'https://mcp.figma.com/mcp' },
          '/home/.cursor/mcp.json',
        ),
      ]),
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude, 'cursor-agent': cursor }),
      fakeProjects([]),
      new McpServerStoreService({ root: tempDir('mcp-discovery-root-') }),
      fakeSettings([]),
    );

    const [found] = (await discovery.candidates([])).candidates;

    expect(found?.heldBy).toBeNull();
    expect(found?.blocked).toBe(
      'Figma lets only clients in its catalog connect. Connect it in Claude and it can be added here, kept in Claude.',
    );
  });

  it('names a profile whose account connectors cannot be listed, and keeps a server already listed as kept in Claude out of the offers', async () => {
    const slackUrl = 'https://mcp.slack.com/mcp';
    const claude = fakeAdapter(() => answer([]), true);
    const cursor = fakeAdapter(() =>
      answer([
        source(
          'user',
          null,
          'slack',
          { type: 'http', url: slackUrl },
          '/home/.cursor/mcp.json',
        ),
      ]),
    );
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    await store.files(null).write(
      'slack',
      mcpServerFileText(
        McpServerFileSchema.parse({
          name: 'slack',
          kind: 'remote',
          url: slackUrl,
          auth: 'oauth',
          heldBy: 'claude',
          movedFrom: [
            {
              cli: 'claude',
              profile: null,
              scope: 'connector',
              name: 'claude.ai Slack',
              on: true,
            },
          ],
        }),
      ),
      { approve: true },
    );
    const discovery = discoveryOf(
      fakeRegistry({ claude, 'cursor-agent': cursor }),
      fakeProjects([]),
      store,
      fakeSettings([]),
      fakeAgentMcp(() => Promise.resolve(null)),
    );

    const listed = await discovery.list([]);

    expect(listed.servers).toEqual([]);
    expect(listed.unreadable).toEqual([
      expect.objectContaining({
        cli: 'claude',
        reason: expect.stringContaining(
          'account connectors could not be listed',
        ),
      }),
    ]);
  });
});
