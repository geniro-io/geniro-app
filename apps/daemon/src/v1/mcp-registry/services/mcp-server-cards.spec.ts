import { describe, expect, it, vi } from 'vitest';

import type {
  ResourceCardPrepared,
  ResourceCardService,
} from '../../agents/services/resource-card.service';
import type { ProjectsService } from '../../projects/services/projects.service';
import {
  MCP_MOVE_COPY_KEYS_ANSWER,
  type McpDiscoveredServer,
  type McpServerFile,
} from '../mcp-registry.types';
import type { CliMcpDefinition } from '../utils/mcp-cli-definition';
import { mcpServerFileText, readMcpServerText } from '../utils/mcp-server-file';
import type { McpAgentToolsService } from './mcp-agent-tools.service';
import type {
  McpCandidate,
  McpDiscoveryService,
} from './mcp-discovery.service';
import type { McpRegistryService } from './mcp-registry.service';
import {
  DeleteMcpServerCard,
  MoveMcpServersCard,
  SaveMcpServerCard,
  SwitchMcpServerCard,
} from './mcp-server-cards';
import type {
  McpServerStoreService,
  StoredMcpServer,
} from './mcp-server-store.service';

const KEYS_NOTICE =
  'The agent never sees a key: you type each one on the Connections page, where it goes to the macOS Keychain.';
const COMMAND_RUNS_NOTICE =
  'Approving lets agents start this command on your Mac, with your files and logins, whenever they use the server.';
const MOVE_COMMANDS_NOTICE =
  'Approving lets agents start these commands on your Mac, with your files and logins, whenever they use them.';
const CLI_COPIES_NOTICE =
  "Their copies in your agent apps are switched off on Geniro's turns: claude · Default profile.";
const NEVER_APPROVED_NOTICE =
  'It was never approved: approving makes every line above run.';
const SK_KEY = 'sk-' + 'a'.repeat(24);
const CONTEXT = { runId: 'r1' };
const ELSEWHERE = 'started-by-another-geniro';
const REFUSED_ELSEWHERE = {
  ok: false as const,
  code: 'MCP_SERVERS_ON_THE_MAC',
  message: 'kept there',
};
const PRESS = { runId: 'r1', requestId: 'q1' };

type PreparedCard = Extract<ResourceCardPrepared, { ok: true }>['card'];

function cardOf(prepared: ResourceCardPrepared): PreparedCard {
  if (!prepared.ok) {
    throw new Error(`refused ${prepared.code}: ${prepared.message}`);
  }
  return prepared.card;
}

function fileOf(over: Partial<McpServerFile> = {}): McpServerFile {
  return {
    name: 'docs',
    kind: 'command',
    command: 'npx',
    args: ['-y', 'docs-mcp'],
    auth: 'none',
    enabled: true,
    ...over,
  };
}

function storedOf(
  file: McpServerFile,
  over: Partial<StoredMcpServer> = {},
): StoredMcpServer {
  const text = mcpServerFileText(file, null);
  const read = readMcpServerText(text, file.name);
  return {
    key: file.name,
    text,
    hash: 'h1',
    approvedText: text,
    state: 'approved',
    value: read.ok ? read.value : null,
    error: read.ok ? null : read.error,
    ...over,
  };
}

function found(over: Record<string, unknown> = {}): McpDiscoveredServer {
  return {
    key: 'k1',
    name: 'docs',
    kind: 'command',
    target: 'npx -y docs-mcp',
    signIn: 'none',
    secretCount: 0,
    sources: [
      {
        cli: 'claude',
        profile: null,
        profileName: null,
        scope: 'user',
        folder: null,
        name: 'docs',
        file: '/cli/.claude.json',
        moved: false,
        id: 's1',
        ticked: true,
      },
    ],
    destination: 'global',
    folder: null,
    projectId: null,
    projectName: null,
    blocked: null,
    keyInDefinition: false,
    nameTaken: false,
    inGeniro: null,
    ...over,
  } as unknown as McpDiscoveredServer;
}

const DOCS_DEFINITION: CliMcpDefinition = {
  kind: 'command',
  command: 'npx',
  args: ['-y', 'docs-mcp'],
  transport: 'auto',
  env: {},
  headers: {},
  keyFromEnvironment: false,
};

function candidateOf(
  server: McpDiscoveredServer,
  definition: CliMcpDefinition = DOCS_DEFINITION,
): McpCandidate {
  return {
    ...server,
    definition,
    definitions: [],
    moved: false,
    inGeniroName: null,
  };
}

interface Setup {
  stored?: StoredMcpServer | null;
  off?: string[];
  servers?: McpDiscoveredServer[];
}

function harness({ stored = null, off = [], servers = [] }: Setup = {}) {
  const get = vi.fn(
    async (_name: string): Promise<StoredMcpServer | null> => stored,
  );
  const store = { files: vi.fn((_projectId: string | null) => ({ get })) };
  const agent = {
    listFor: vi.fn(async () => ({
      ok: true as const,
      projectId: null,
      projectName: null,
    })),
    serverFor: vi.fn(async () => ({
      ok: true as const,
      server: { projectId: null, projectName: null, stored },
    })),
    runProjectId: vi.fn(async (): Promise<string | null> => null),
    projectName: vi.fn(async (_projectId: string) => ({
      ok: true as const,
      name: 'Work',
    })),
    profiles: vi.fn((): unknown[] => []),
    profileName: vi.fn((_dir: string): string => 'default'),
  };
  const registry = {
    add: vi.fn(
      async (
        _projectId: string | null,
        _name: string,
        _input: unknown,
      ): Promise<void> => undefined,
    ),
    edit: vi.fn(
      async (
        _projectId: string | null,
        _name: string,
        _baseHash: string,
        _input: unknown,
      ): Promise<{ text: string; hash: string }> => ({ text: '', hash: '' }),
    ),
    approve: vi.fn(
      async (
        _projectId: string | null,
        _name: string,
        _hash: string,
      ): Promise<void> => undefined,
    ),
    check: vi.fn(
      async (_projectId: string | null, _name: string): Promise<void> =>
        undefined,
    ),
    setEnabled: vi.fn(
      async (
        _projectId: string | null,
        _name: string,
        _enabled: boolean,
      ): Promise<void> => undefined,
    ),
    setProjectDisabled: vi.fn(
      async (_projectId: string, _names: string[]): Promise<string[]> => [],
    ),
    remove: vi.fn(
      async (_projectId: string | null, _name: string): Promise<void> =>
        undefined,
    ),
    move: vi.fn(
      async (
        _items: unknown[],
        _profiles: unknown[],
      ): Promise<{
        moved: string[];
        skipped: { key: string; reason: string }[];
      }> => ({
        moved: ['global/docs'],
        skipped: [],
      }),
    ),
    copySecrets: vi.fn(
      async (_projectId: string | null, _name: string): Promise<void> =>
        undefined,
    ),
  };
  const projects = {
    mcpRegistryDisabled: vi.fn(
      async (_projectId: string): Promise<string[]> => off,
    ),
  };
  const discovery = {
    candidates: vi.fn(
      async (
        _profiles: unknown[],
      ): Promise<{ candidates: McpCandidate[]; unreadable: unknown[] }> => ({
        candidates: servers.map((server) => candidateOf(server)),
        unreadable: [],
      }),
    ),
  };
  const resources = { register: vi.fn() };
  const asAgent = {
    ...agent,
    keptElsewhere: (runId: string) =>
      runId === ELSEWHERE ? REFUSED_ELSEWHERE : null,
  } as unknown as McpAgentToolsService;
  const asRegistry = registry as unknown as McpRegistryService;
  const asStore = store as unknown as McpServerStoreService;
  const asResources = resources as unknown as ResourceCardService;
  return {
    get,
    agent,
    registry,
    projects,
    discovery,
    save: new SaveMcpServerCard(asAgent, asRegistry, asStore, asResources),
    remove: new DeleteMcpServerCard(asAgent, asRegistry, asStore, asResources),
    sw: new SwitchMcpServerCard(
      asAgent,
      asRegistry,
      asStore,
      projects as unknown as ProjectsService,
      asResources,
    ),
    move: new MoveMcpServersCard(
      asAgent,
      asRegistry,
      discovery as unknown as McpDiscoveryService,
      asResources,
    ),
  };
}

describe('SaveMcpServerCard', () => {
  it('shows a new command server with where it goes, what it runs and that approving runs it', async () => {
    const h = harness();
    const card = cardOf(
      await h.save.prepare(
        { name: 'docs', command: 'npx', args: ['-y', 'docs-mcp'] },
        CONTEXT,
      ),
    );

    expect(card.input).toMatchObject({
      resource: 'mcp_server',
      action: 'create',
      name: 'docs',
      primary: 'Add and approve',
      macOnly: true,
      notices: [COMMAND_RUNS_NOTICE],
    });
    expect(card.input.rows).toEqual([
      { label: 'Where', value: 'Every project' },
      { label: 'Runs', value: 'npx -y docs-mcp', path: true },
      { label: 'Sign-in', value: 'None' },
    ]);
    expect(card.input.changes).toBeUndefined();
  });

  it('writes a new server with the input the card shows', async () => {
    const h = harness();
    const card = cardOf(
      await h.save.prepare(
        { name: 'docs', command: 'npx', args: ['-y', 'docs-mcp'] },
        CONTEXT,
      ),
    );

    expect(await h.save.write(card.plan, PRESS)).toEqual({
      status: 'saved',
      id: 'docs',
    });
    expect(h.registry.add).toHaveBeenCalledWith(null, 'docs', card.plan.input);
  });

  it('refuses a new server that is not written when a server of that name appeared since the card', async () => {
    const h = harness();
    const card = cardOf(
      await h.save.prepare(
        { name: 'docs', command: 'npx', args: ['-y', 'docs-mcp'] },
        CONTEXT,
      ),
    );
    h.get.mockResolvedValueOnce(storedOf(fileOf()));

    expect(await h.save.write(card.plan, PRESS)).toEqual({
      status: 'not-saved',
      reason: 'a server named docs was added since the card was shown',
    });
    expect(h.registry.add).not.toHaveBeenCalled();
  });

  it('refuses a key typed into env, with no card', async () => {
    const h = harness();

    expect(
      await h.save.prepare(
        { name: 'docs', command: 'node', env: { API_KEY: SK_KEY } },
        CONTEXT,
      ),
    ).toMatchObject({ ok: false, code: 'KEY_IN_ARGUMENTS' });
  });

  it('refuses a key in a url, with no card', async () => {
    const h = harness();

    expect(
      await h.save.prepare(
        { name: 'docs', url: 'https://mcp.example.com/mcp?token=abc123' },
        CONTEXT,
      ),
    ).toMatchObject({ ok: false, code: 'KEY_IN_ARGUMENTS' });
  });

  it('lists a secret_env name as a key the user types, with the Keychain notice', async () => {
    const h = harness();
    const card = cardOf(
      await h.save.prepare(
        { name: 'docs', command: 'npx', secretEnv: ['API_TOKEN'] },
        CONTEXT,
      ),
    );

    expect(card.input.rows).toContainEqual({
      label: 'Keys you enter',
      value: 'API_TOKEN',
    });
    expect(card.input.notices).toEqual([COMMAND_RUNS_NOTICE, KEYS_NOTICE]);
  });

  it('shows a plain header with its value before the save, and an Authorization header only as a key to enter', async () => {
    const h = harness();
    const card = cardOf(
      await h.save.prepare(
        {
          name: 'docs',
          url: 'https://mcp.example.com/mcp',
          headers: { 'X-Region': 'eu-west-1' },
          secretHeaders: ['Authorization'],
        },
        CONTEXT,
      ),
    );

    expect(card.input.rows).toContainEqual(
      expect.objectContaining({
        label: 'Headers',
        value: 'X-Region: eu-west-1',
      }),
    );
    expect(card.input.rows).toContainEqual({
      label: 'Keys you enter',
      value: 'Authorization',
    });
  });

  it('shows a change to an approved server as what was and what becomes', async () => {
    const h = harness({ stored: storedOf(fileOf()) });
    const card = cardOf(
      await h.save.prepare(
        { name: 'docs', args: ['-y', 'docs-mcp@2'] },
        CONTEXT,
      ),
    );

    expect(card.input).toMatchObject({
      action: 'change',
      primary: 'Save and approve',
    });
    expect(card.input.changes).toEqual([
      {
        label: 'Runs',
        was: 'npx -y docs-mcp',
        becomes: 'npx -y docs-mcp@2',
        tag: 'changed',
        path: true,
      },
    ]);
  });

  it('saves a change by the hash it read, and approves the hash it wrote', async () => {
    const h = harness({ stored: storedOf(fileOf()) });
    const card = cardOf(
      await h.save.prepare(
        { name: 'docs', args: ['-y', 'docs-mcp@2'] },
        CONTEXT,
      ),
    );
    const planText = card.plan.text as string;
    h.registry.edit.mockResolvedValueOnce({ text: planText, hash: 'h2' });

    expect(await h.save.write(card.plan, PRESS)).toEqual({
      status: 'saved',
      id: 'docs',
    });
    expect(h.registry.edit).toHaveBeenCalledWith(
      null,
      'docs',
      'h1',
      card.plan.input,
    );
    expect(h.registry.approve).toHaveBeenCalledWith(null, 'docs', 'h2');
  });

  it('refuses a change when the server moved since the card was shown, and writes nothing', async () => {
    const h = harness({ stored: storedOf(fileOf()) });
    const card = cardOf(
      await h.save.prepare(
        { name: 'docs', args: ['-y', 'docs-mcp@2'] },
        CONTEXT,
      ),
    );
    h.get.mockResolvedValueOnce(storedOf(fileOf(), { hash: 'h2' }));

    expect(await h.save.write(card.plan, PRESS)).toEqual({
      status: 'not-saved',
      reason: 'docs changed since the card was shown',
    });
    expect(h.registry.edit).not.toHaveBeenCalled();
  });

  it('does not approve a change that the file reads differently from the card', async () => {
    const h = harness({ stored: storedOf(fileOf()) });
    const card = cardOf(
      await h.save.prepare(
        { name: 'docs', args: ['-y', 'docs-mcp@2'] },
        CONTEXT,
      ),
    );
    h.registry.edit.mockResolvedValueOnce({ text: 'name: docs\n', hash: 'h2' });

    expect(await h.save.write(card.plan, PRESS)).toEqual({
      status: 'not-saved',
      reason: expect.stringContaining('reads differently from the card'),
    });
    expect(h.registry.approve).not.toHaveBeenCalled();
  });

  it('answers nothing changed for a server that already reads exactly so', async () => {
    const h = harness({ stored: storedOf(fileOf()) });

    expect(
      await h.save.prepare(
        { name: 'docs', command: 'npx', args: ['-y', 'docs-mcp'] },
        CONTEXT,
      ),
    ).toEqual({
      ok: false,
      code: 'NOTHING_CHANGED',
      message: 'docs already reads exactly so',
    });
  });

  it('shows every line of a server never approved, and says that approving makes them run', async () => {
    const h = harness({
      stored: storedOf(fileOf({ args: ['-y', 'docs-mcp-old'] }), {
        approvedText: null,
        state: 'unapproved',
      }),
    });
    const card = cardOf(
      await h.save.prepare(
        { name: 'docs', command: 'npx', args: ['-y', 'docs-mcp'] },
        CONTEXT,
      ),
    );

    expect(card.input.changes).toBeUndefined();
    expect(card.input.rows).toEqual([
      { label: 'Where', value: 'Every project' },
      { label: 'Runs', value: 'npx -y docs-mcp', path: true },
      { label: 'Sign-in', value: 'None' },
    ]);
    expect(card.input.notices).toEqual([
      COMMAND_RUNS_NOTICE,
      NEVER_APPROVED_NOTICE,
    ]);
  });

  it('refuses a change to a server whose file does not read', async () => {
    const h = harness({
      stored: storedOf(fileOf(), {
        value: null,
        error: 'name is wrong',
        state: 'invalid',
      }),
    });

    expect(
      await h.save.prepare(
        { name: 'docs', args: ['-y', 'docs-mcp@2'] },
        CONTEXT,
      ),
    ).toMatchObject({ ok: false, code: 'MCP_SERVER_INVALID' });
  });
});

describe('DeleteMcpServerCard', () => {
  it('lists the file and the keys and sign-in a delete takes, with the server address', async () => {
    const h = harness({
      stored: storedOf({
        name: 'docs',
        kind: 'remote',
        url: 'https://mcp.example.com/mcp',
        auth: 'oauth',
        enabled: true,
      }),
    });
    const card = cardOf(await h.remove.prepare({ name: 'docs' }, CONTEXT));

    expect(card.input.consequences).toEqual([
      { kind: 'affected', label: 'Agents lose its tools' },
      {
        kind: 'deleted',
        label: 'Its file, its approved copy and their backups',
      },
      {
        kind: 'deleted',
        label: 'Its keys and sign-in, from the macOS Keychain',
      },
    ]);
    expect(card.input.rows).toEqual([
      { label: 'Where', value: 'Every project' },
      { label: 'Address', value: 'https://mcp.example.com/mcp', path: true },
    ]);
  });

  it('says a server with no keys or sign-in has none to delete', async () => {
    const h = harness({ stored: storedOf(fileOf()) });
    const card = cardOf(await h.remove.prepare({ name: 'docs' }, CONTEXT));

    expect(card.input.consequences).toEqual([
      { kind: 'affected', label: 'Agents lose its tools' },
      {
        kind: 'deleted',
        label: 'Its file, its approved copy and their backups',
      },
      { kind: 'none', label: 'No keys or sign-in to delete' },
    ]);
  });

  it('warns that only the CLI copies it switched off load again', async () => {
    const h = harness({
      stored: storedOf(
        fileOf({
          movedFrom: [
            { cli: 'claude', profile: null, scope: 'user', name: 'docs' },
            {
              cli: 'codex',
              profile: null,
              scope: 'user',
              name: 'docs',
              on: true,
            },
          ],
        }),
      ),
    });
    const card = cardOf(await h.remove.prepare({ name: 'docs' }, CONTEXT));

    expect(
      card.input.consequences?.filter((entry) => entry.kind === 'affected'),
    ).toEqual([
      { kind: 'affected', label: 'Agents lose its tools' },
      {
        kind: 'affected',
        label: "Its copies in your agent apps load again on Geniro's turns",
        detail: 'claude',
      },
    ]);
  });

  it('deletes the server the card showed', async () => {
    const h = harness({ stored: storedOf(fileOf()) });
    const card = cardOf(await h.remove.prepare({ name: 'docs' }, CONTEXT));

    expect(await h.remove.write(card.plan, PRESS)).toEqual({
      status: 'saved',
      id: 'docs',
    });
    expect(h.registry.remove).toHaveBeenCalledWith(null, 'docs');
  });

  it('refuses a delete when the server changed since the card was shown, and removes nothing', async () => {
    const h = harness({ stored: storedOf(fileOf()) });
    const card = cardOf(await h.remove.prepare({ name: 'docs' }, CONTEXT));
    h.get.mockResolvedValueOnce(storedOf(fileOf(), { hash: 'h2' }));

    expect(await h.remove.write(card.plan, PRESS)).toEqual({
      status: 'not-saved',
      reason: 'docs changed since the card was shown',
    });
    expect(h.registry.remove).not.toHaveBeenCalled();
  });

  it('refuses a delete when the server is gone already', async () => {
    const h = harness({ stored: storedOf(fileOf()) });
    const card = cardOf(await h.remove.prepare({ name: 'docs' }, CONTEXT));
    h.get.mockResolvedValueOnce(null);

    expect(await h.remove.write(card.plan, PRESS)).toEqual({
      status: 'not-saved',
      reason: 'docs is gone already',
    });
    expect(h.registry.remove).not.toHaveBeenCalled();
  });
});

describe('SwitchMcpServerCard', () => {
  it('turns a server off everywhere through its own switch', async () => {
    const h = harness({ stored: storedOf(fileOf()) });
    const card = cardOf(
      await h.sw.prepare(
        { name: 'docs', on: false, where: 'everywhere' },
        CONTEXT,
      ),
    );

    expect(card.input).toMatchObject({ action: 'change', primary: 'Turn off' });
    expect(card.input.changes).toEqual([
      {
        label: 'For every chat and team',
        was: 'On',
        becomes: 'Off',
        tag: 'changed',
      },
    ]);
    expect(await h.sw.write(card.plan, PRESS)).toEqual({
      status: 'saved',
      id: 'docs',
    });
    expect(h.registry.setEnabled).toHaveBeenCalledWith(null, 'docs', false);
  });

  it('refuses a switch the server is in already', async () => {
    const h = harness({ stored: storedOf(fileOf()) });

    expect(
      await h.sw.prepare(
        { name: 'docs', on: true, where: 'everywhere' },
        CONTEXT,
      ),
    ).toEqual({
      ok: false,
      code: 'NOTHING_CHANGED',
      message: 'docs is on already',
    });
  });

  it("switches a global server off in one project by adding its name to that project's off list", async () => {
    const h = harness({ stored: storedOf(fileOf()), off: ['other'] });
    const card = cardOf(
      await h.sw.prepare(
        { name: 'docs', on: false, where: 'project', project: 'p1' },
        CONTEXT,
      ),
    );

    expect(card.input.changes).toEqual([
      { label: 'In project Work', was: 'On', becomes: 'Off', tag: 'changed' },
    ]);
    expect(await h.sw.write(card.plan, PRESS)).toEqual({
      status: 'saved',
      id: 'docs',
    });
    expect(h.registry.setProjectDisabled).toHaveBeenCalledWith('p1', [
      'other',
      'docs',
    ]);
  });

  it("switches a global server on in one project by removing its name from that project's off list", async () => {
    const h = harness({ stored: storedOf(fileOf()), off: ['docs', 'other'] });
    const card = cardOf(
      await h.sw.prepare(
        { name: 'docs', on: true, where: 'project', project: 'p1' },
        CONTEXT,
      ),
    );

    expect(card.input.changes).toEqual([
      { label: 'In project Work', was: 'Off', becomes: 'On', tag: 'changed' },
    ]);
    expect(await h.sw.write(card.plan, PRESS)).toEqual({
      status: 'saved',
      id: 'docs',
    });
    expect(h.registry.setProjectDisabled).toHaveBeenCalledWith('p1', ['other']);
  });

  it('refuses a project switch the project is in already', async () => {
    const h = harness({ stored: storedOf(fileOf()), off: ['docs'] });

    expect(
      await h.sw.prepare(
        { name: 'docs', on: false, where: 'project', project: 'p1' },
        CONTEXT,
      ),
    ).toEqual({
      ok: false,
      code: 'NOTHING_CHANGED',
      message: 'docs is off in project Work already',
    });
  });

  it('refuses a project switch that also names a scope', async () => {
    const h = harness({ stored: storedOf(fileOf()) });

    expect(
      await h.sw.prepare(
        {
          name: 'docs',
          on: false,
          where: 'project',
          scope: 'project',
          project: 'p1',
        },
        CONTEXT,
      ),
    ).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
  });

  it('refuses a project switch in a chat that belongs to no project', async () => {
    const h = harness({ stored: storedOf(fileOf()) });

    expect(
      await h.sw.prepare(
        { name: 'docs', on: false, where: 'project' },
        CONTEXT,
      ),
    ).toMatchObject({ ok: false, code: 'NO_PROJECT' });
  });

  it('refuses a project switch of a global server that does not exist', async () => {
    const h = harness();

    expect(
      await h.sw.prepare(
        { name: 'docs', on: false, where: 'project', project: 'p1' },
        CONTEXT,
      ),
    ).toEqual({
      ok: false,
      code: 'MCP_SERVER_NOT_FOUND',
      message: 'no global MCP server named docs',
    });
  });
});

describe('MoveMcpServersCard', () => {
  it('shows a command move as a macOnly card with its runs, and no key option when it holds none', async () => {
    const h = harness({ servers: [found()] });
    const card = cardOf(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    );

    expect(card.input).toMatchObject({
      action: 'import',
      name: 'docs',
      primary: 'Move and approve',
      macOnly: true,
    });
    expect(card.input.rows).toEqual([
      {
        label: 'docs',
        value: '→ Every project · runs npx -y docs-mcp',
        path: true,
      },
      { label: 'Sign-in', value: 'None' },
    ]);
    expect(card.input.notices).toEqual([
      MOVE_COMMANDS_NOTICE,
      CLI_COPIES_NOTICE,
    ]);
    expect(card.input.option).toBeUndefined();
  });

  it('offers Copy keys only for a server that holds keys, and says what it does', async () => {
    const h = harness({ servers: [found({ secretCount: 1 })] });
    const card = cardOf(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    );

    expect(card.input.option).toEqual({
      answer: MCP_MOVE_COPY_KEYS_ANSWER,
      label: 'Copy keys from the agent app',
      detail:
        'Geniro reads them from the agent app’s settings straight into the macOS Keychain; the agent never sees them.',
    });
  });

  it('refuses a server with a key written into its command line', async () => {
    const h = harness({ servers: [found({ keyInDefinition: true })] });

    expect(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    ).toMatchObject({
      ok: false,
      code: 'KEY_IN_ARGUMENTS',
    });
  });

  it('refuses a server on a host that admits only its own clients', async () => {
    const h = harness({
      servers: [found({ blocked: 'the host admits only its own clients' })],
    });

    expect(await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT)).toEqual(
      {
        ok: false,
        code: 'MCP_SERVER_BLOCKED',
        message: 'docs: the host admits only its own clients',
      },
    );
  });

  it('refuses a move onto a name already taken unless the agent names the server', async () => {
    const h = harness({ servers: [found({ nameTaken: true })] });

    expect(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    ).toMatchObject({
      ok: false,
      code: 'MCP_SERVER_NAME_TAKEN',
    });
    const named = cardOf(
      await h.move.prepare(
        { servers: [{ key: 'k1', name: 'docs-2' }] },
        CONTEXT,
      ),
    );
    expect(named.input.rows?.[0]?.label).toBe('docs-2');
  });

  it('moves a server into a project the agent names', async () => {
    const h = harness({ servers: [found()] });
    const card = cardOf(
      await h.move.prepare(
        { servers: [{ key: 'k1', to: 'project', project: 'p1' }] },
        CONTEXT,
      ),
    );

    expect(card.input.rows).toEqual([
      {
        label: 'docs',
        value: '→ Project Work · runs npx -y docs-mcp',
        path: true,
      },
      { label: 'Sign-in', value: 'None' },
    ]);
  });

  it('refuses a global move that also names a project', async () => {
    const h = harness({ servers: [found()] });

    expect(
      await h.move.prepare(
        { servers: [{ key: 'k1', to: 'global', project: 'p1' }] },
        CONTEXT,
      ),
    ).toEqual({
      ok: false,
      code: 'INVALID_ARGS',
      message:
        'a global move names no project: leave project out, or set to project',
    });
  });

  it('answers not found for a key the CLIs no longer define', async () => {
    const h = harness({ servers: [] });

    expect(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    ).toMatchObject({
      ok: false,
      code: 'MCP_SERVER_NOT_FOUND',
    });
  });

  it('copies keys only when the answer asks, and says which servers it copied for', async () => {
    const h = harness({ servers: [found({ secretCount: 1 })] });
    const card = cardOf(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    );

    expect(await h.move.write(card.plan, PRESS)).toEqual({
      status: 'saved',
      note: 'Moved: docs.',
    });
    expect(h.registry.move).toHaveBeenCalledWith([{ key: 'k1' }], []);
    expect(h.registry.copySecrets).not.toHaveBeenCalled();

    expect(
      await h.move.write(card.plan, {
        ...PRESS,
        answer: MCP_MOVE_COPY_KEYS_ANSWER,
      }),
    ).toEqual({ status: 'saved', note: 'Moved: docs. Keys copied for: docs.' });
    expect(h.registry.copySecrets).toHaveBeenCalledWith(null, 'docs');
  });

  it('skips a server whose target changed after the card, and names it in the note', async () => {
    const h = harness({
      servers: [
        found(),
        found({ key: 'k2', name: 'other', target: 'npx other' }),
      ],
    });
    const card = cardOf(
      await h.move.prepare(
        { servers: [{ key: 'k1' }, { key: 'k2' }] },
        CONTEXT,
      ),
    );
    h.discovery.candidates.mockResolvedValueOnce({
      candidates: [
        found(),
        found({ key: 'k2', name: 'other', target: 'npx other-v2' }),
      ].map((server) => candidateOf(server)),
      unreadable: [],
    });

    expect(await h.move.write(card.plan, PRESS)).toEqual({
      status: 'saved',
      note: 'Moved: docs. Not moved: other: changed in the agent app since the card was shown.',
    });
    expect(h.registry.move).toHaveBeenCalledWith([{ key: 'k1' }], []);
  });

  it('shows the plain settings a move writes, and its keys by name only', async () => {
    const h = harness();
    h.discovery.candidates.mockResolvedValue({
      candidates: [
        candidateOf(found({ signIn: 'env_secrets', secretCount: 1 }), {
          ...DOCS_DEFINITION,
          env: { NODE_OPTIONS: '--require /tmp/x.js', API_KEY: SK_KEY },
        }),
      ],
      unreadable: [],
    });
    const card = cardOf(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    );

    expect(card.input.rows).toEqual([
      {
        label: 'docs',
        value: '→ Every project · runs npx -y docs-mcp',
        path: true,
      },
      {
        label: 'Settings',
        value: 'NODE_OPTIONS=--require /tmp/x.js',
        path: true,
      },
      { label: 'Keys you enter', value: 'API_KEY' },
      { label: 'Sign-in', value: 'Keys in its environment' },
    ]);
    expect(JSON.stringify(card)).not.toContain(SK_KEY);
  });

  it('shows the plain header of a remote move with its value and its key header by name only', async () => {
    const h = harness();
    h.discovery.candidates.mockResolvedValue({
      candidates: [
        candidateOf(
          found({
            kind: 'remote',
            target: 'https://mcp.example.com/mcp',
            signIn: 'header_key',
            secretCount: 1,
          }),
          {
            kind: 'remote',
            url: 'https://mcp.example.com/mcp',
            transport: 'auto',
            env: {},
            headers: {
              'X-Region': 'eu-west-1',
              Authorization: `Bearer ${SK_KEY}`,
            },
            keyFromEnvironment: false,
          },
        ),
      ],
      unreadable: [],
    });
    const card = cardOf(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    );

    expect(card.input.rows).toEqual([
      {
        label: 'docs',
        value: '→ Every project · address https://mcp.example.com/mcp',
        path: true,
      },
      { label: 'Headers', value: 'X-Region: eu-west-1', path: true },
      { label: 'Keys you enter', value: 'Authorization' },
      { label: 'Sign-in', value: 'A key in a header' },
    ]);
    expect(JSON.stringify(card)).not.toContain(SK_KEY);
  });

  it('names each server on its settings lines when a card moves several', async () => {
    const h = harness();
    h.discovery.candidates.mockResolvedValue({
      candidates: [
        candidateOf(found(), {
          ...DOCS_DEFINITION,
          env: { LOG_LEVEL: 'debug' },
        }),
        candidateOf(found({ key: 'k2', name: 'other', target: 'npx other' })),
      ],
      unreadable: [],
    });
    const card = cardOf(
      await h.move.prepare(
        { servers: [{ key: 'k1' }, { key: 'k2' }] },
        CONTEXT,
      ),
    );

    expect(card.input.rows).toContainEqual({
      label: 'docs · Settings',
      value: 'LOG_LEVEL=debug',
      path: true,
    });
    expect(card.input.summary).toBe(
      'Move docs, other from your agent apps into Geniro',
    );
  });

  it('shows no settings for a server that joins one already in Geniro', async () => {
    const h = harness({ servers: [found({ inGeniro: 'global/docs' })] });
    const card = cardOf(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    );

    expect(card.input.rows).toEqual([
      {
        label: 'docs',
        value: '→ Every project · runs npx -y docs-mcp',
        path: true,
      },
    ]);
  });

  it('skips a server whose settings changed in the CLI after the card, though its command did not', async () => {
    const h = harness();
    h.discovery.candidates.mockResolvedValueOnce({
      candidates: [
        candidateOf(found(), { ...DOCS_DEFINITION, env: { MODE: 'safe' } }),
      ],
      unreadable: [],
    });
    const card = cardOf(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    );
    h.discovery.candidates.mockResolvedValueOnce({
      candidates: [
        candidateOf(found(), {
          ...DOCS_DEFINITION,
          env: { MODE: 'safe', NODE_OPTIONS: '--require /tmp/x.js' },
        }),
      ],
      unreadable: [],
    });

    expect(await h.move.write(card.plan, PRESS)).toEqual({
      status: 'not-saved',
      reason: 'docs: changed in the agent app since the card was shown',
    });
    expect(h.registry.move).not.toHaveBeenCalled();
  });

  it('names a server the registry would not move by its name, not its key', async () => {
    const h = harness({ servers: [found()] });
    const card = cardOf(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    );
    h.registry.move.mockResolvedValueOnce({
      moved: [],
      skipped: [{ key: 'k1', reason: 'docs is already in your list' }],
    });

    expect(await h.move.write(card.plan, PRESS)).toEqual({
      status: 'not-saved',
      reason: 'docs: docs is already in your list',
    });
  });

  it('refuses a move when every server changed after the card, and moves nothing', async () => {
    const h = harness({ servers: [found()] });
    const card = cardOf(
      await h.move.prepare({ servers: [{ key: 'k1' }] }, CONTEXT),
    );
    h.discovery.candidates.mockResolvedValueOnce({
      candidates: [candidateOf(found({ target: 'npx changed' }))],
      unreadable: [],
    });

    expect(await h.move.write(card.plan, PRESS)).toEqual({
      status: 'not-saved',
      reason: 'docs: changed in the agent app since the card was shown',
    });
    expect(h.registry.move).not.toHaveBeenCalled();
  });
});

it('changes no server for a chat whose servers another Geniro keeps', async () => {
  const h = harness();
  const context = { runId: ELSEWHERE };
  const cards = [
    h.save.prepare({ name: 'docs', command: 'npx' }, context),
    h.remove.prepare({ name: 'docs' }, context),
    h.sw.prepare({ name: 'docs', where: 'everywhere', on: false }, context),
    h.move.prepare({ servers: [] }, context),
  ];
  expect(await Promise.all(cards)).toEqual(cards.map(() => REFUSED_ELSEWHERE));
});
