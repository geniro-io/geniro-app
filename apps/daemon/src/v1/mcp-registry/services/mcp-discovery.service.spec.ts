import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import type {
  AgentMcpServerSource,
  AgentMcpServerSources,
} from '../../agents/adapters/adapter.types';
import type { AgentAdapter } from '../../agents/adapters/agent-adapter';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { AgentKind } from '../../runs/runs.types';
import { McpServerFileSchema } from '../mcp-registry.types';
import { mcpServerFileText } from '../utils/mcp-server-file';
import { McpDiscoveryService } from './mcp-discovery.service';
import { McpServerStoreService } from './mcp-server-store.service';

type SourcesRead = (input: {
  configDir: string | null;
  folders: readonly string[];
}) => Promise<AgentMcpServerSources>;

function answer(
  sources: AgentMcpServerSource[],
  unavailableReason: string | null = null,
): Promise<AgentMcpServerSources> {
  return Promise.resolve({ sources, unavailableReason });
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

function fakeAdapter(read: SourcesRead): AgentAdapter {
  return { readMcpServerSources: read } as unknown as AgentAdapter;
}

function fakeRegistry(
  adapters: Partial<Record<AgentKind, AgentAdapter>>,
): AgentAdapterRegistry {
  return {
    all: () =>
      new Map(Object.entries(adapters)) as ReadonlyMap<AgentKind, AgentAdapter>,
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
    const discovery = new McpDiscoveryService(
      fakeRegistry({ claude, 'cursor-agent': cursor }),
      fakeProjects([]),
      store,
      fakeSettings([]),
    );

    const { servers } = await discovery.list();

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
    const discovery = new McpDiscoveryService(
      fakeRegistry({ 'cursor-agent': cursor }),
      fakeProjects([{ id: 'p-a', name: 'Alpha', folder: folderA }]),
      store,
      fakeSettings([]),
    );

    const byName = new Map(
      (await discovery.list()).servers.map((s) => [s.name, s]),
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

  it('reads a configured profile as well as the default config', async () => {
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
    const discovery = new McpDiscoveryService(
      fakeRegistry({ claude }),
      fakeProjects([]),
      store,
      fakeSettings([{ agent: 'claude', dir: '/profiles/work', name: 'Work' }]),
    );

    const billing = (await discovery.list()).servers.find(
      (s) => s.name === 'billing',
    );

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
    const discovery = new McpDiscoveryService(
      fakeRegistry({ claude }),
      fakeProjects([]),
      store,
      fakeSettings([]),
    );

    expect((await discovery.list()).servers).toEqual([]);
    const { candidates } = await discovery.candidates();
    expect(candidates.find((c) => c.name === 'linear')?.moved).toBe(true);
  });

  it('marks a candidate whose name its destination list already has', async () => {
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
    const discovery = new McpDiscoveryService(
      fakeRegistry({ 'cursor-agent': cursor }),
      fakeProjects([{ id: 'p-a', name: 'Alpha', folder }]),
      store,
      fakeSettings([]),
    );

    const [db] = (await discovery.list()).servers;
    expect(db).toMatchObject({ name: 'db', nameTaken: true });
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
      answer([], "geniro does not read grok's MCP configuration"),
    );
    const cursor = fakeAdapter(() => Promise.reject(new Error('boom')));
    const store = new McpServerStoreService({
      root: tempDir('mcp-discovery-root-'),
    });
    const discovery = new McpDiscoveryService(
      fakeRegistry({ claude, grok, 'cursor-agent': cursor }),
      fakeProjects([]),
      store,
      fakeSettings([]),
    );

    const listed = await discovery.list();

    expect(listed.servers.map((s) => s.name)).toEqual(['linear']);
    expect(listed.unreadable).toEqual(
      expect.arrayContaining([
        {
          cli: 'grok',
          reason: "geniro does not read grok's MCP configuration",
        },
        expect.objectContaining({
          cli: 'cursor-agent',
          reason: expect.stringContaining('boom'),
        }),
      ]),
    );
    expect(listed.unreadable.map((u) => u.cli)).not.toContain('claude');
  });
});
