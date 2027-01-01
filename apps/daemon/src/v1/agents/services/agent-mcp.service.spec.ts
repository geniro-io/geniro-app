import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';

import { clearSecrets, redactSecrets } from '../../diagnostics/utils/redact';
import { AgentKind } from '../../runs/runs.types';
import { spawnAnswering } from '../adapters/__tests__/fake-group-child';
import { freshVocabularyStore } from '../adapters/__tests__/fresh-vocabulary-store';
import type {
  AdapterConfig,
  AgentMcpConfigWriteResult,
  AgentMcpFolderFacts,
  AgentMcpPluginCopyResult,
  AgentMcpServer,
  AgentMcpServerHealth,
  AgentMcpServerSource,
  AgentSpawnInfo,
} from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import { ClaudeAdapter } from '../adapters/claude/claude.adapter';
import { AccountConnections } from './account-connections.service';
import type { AgentAdapterRegistry } from './agent-adapter.registry';
import { AgentMcpService, BLOCKING_LIST_TIMEOUT_MS } from './agent-mcp.service';
import { AgentSessionRegistry } from './agent-session.registry';
import { AgentVersionService } from './agent-version.service';
import {
  ConnectionMemory,
  type ConnectionRef,
} from './connection-memory.service';
import { McpHarvestStore } from './mcp-harvest.store';
import { ProcessRegistry } from './process-registry';

const dirs: string[] = [];

/**
 * A real directory, CANONICALIZED — `resolveValidCwd` runs `realpathSync`, and
 * on macOS `os.tmpdir()` sits under the `/var` → `/private/var` symlink, so an
 * un-resolved fixture path never equals what the service actually passes down.
 */
function realDir(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mcp-svc-')));
  dirs.push(dir);
  return dir;
}

/**
 * A harvest store nothing has ever reported into, on a throwaway file.
 *
 * The default file lives under the real userData dir, so a spec that let it
 * through would read and WRITE the user's own harvest. Empty is also the right
 * default for these specs: with no harvested answer the service falls through
 * to asking the adapter, which is the path they are all about — the harvest
 * short-circuit gets its own tests below.
 */
function emptyHarvest(): McpHarvestStore {
  return new McpHarvestStore({ file: join(realDir(), 'mcp-harvest.json') });
}

afterEach(() => {
  // Before the dir sweep: a spec that took fake timers must not leave them for
  // the next one, which would then hang on the first-paint budget.
  vi.useRealTimers();
  while (dirs.length > 0) {
    rmSync(dirs.pop() as string, { recursive: true, force: true });
  }
});

/**
 * Wait until the adapter has actually been called, rather than counting ticks.
 * The service defers its adapter call (the synchronous-throw guard), and a
 * fixed tick count makes a single-flight regression fail by 5s TIMEOUT instead
 * of by the assertion that names it.
 */
function whenCalled(fn: { mock: { calls: unknown[] } }): Promise<void> {
  return new Promise((resolve) => {
    const check = (): void => {
      if (fn.mock.calls.length > 0) {
        resolve();
        return;
      }
      setTimeout(check, 0);
    };
    check();
  });
}

function server(name: string): AgentMcpServer {
  return {
    name,
    target: `node ${name}.js`,
    transport: 'stdio',
    status: 'connected',
    detail: null,
  };
}

interface Harness {
  service: AgentMcpService;
  /** Of `accounts: true` alone. */
  accounts: AccountConnections;
  sessions: AgentSessionRegistry;
  harvest: McpHarvestStore;
  listMcpServers: ReturnType<typeof vi.fn>;
  readMcpFolderFacts: ReturnType<typeof vi.fn>;
  setNow: (ms: number) => void;
  setMcpServerEnabled: ReturnType<typeof vi.fn>;
  readMcpServerHealth: ReturnType<typeof vi.fn>;
  forgetMcpNeedsAuth: ReturnType<typeof vi.fn>;
  writeMcpConfigDocument: ReturnType<typeof vi.fn>;
  addMcpServer: Mock;
}

interface HarnessOptions {
  version?: string | null;
  /** The CLI's account-connector name prefix (`AdapterConfig.mcp`); null for a CLI without connectors. */
  accountConnectorPrefix?: string | null;
  /** Wire a real store of what is off for every agent; the test switches it. */
  accounts?: boolean;
  /**
   * What the CLI's own config files say — defaults to knowing nothing.
   *
   * PARTIAL: most cases care about one of its lists, and spelling the whole
   * shape in every fixture is how a field added later gets a meaningless value
   * in thirty places rather than in the one that is about it.
   */
  facts?: Partial<AgentMcpFolderFacts>;
  /**
   * A blanket "this CLI cannot be switched at all" reason. Defaults to null —
   * the toggleable CLI. Set it to reach the other branch of `composeListing`.
   */
  toggleUnavailableReason?: string | null;
  /**
   * Why an unapproved server cannot be approved from here. Defaults to null —
   * the CLI that CAN, since that is the arm the panel draws a button for.
   */
  approveUnavailableReason?: string | null;
  /**
   * Why no server can be switched off for one team member's turns. Defaults
   * to null — the CLI that can.
   */
  turnToggleUnavailableReason?: string | null;
  /**
   * A harvest store already holding a turn's report. Defaults to empty, which
   * is what sends every other test down the ask-the-adapter path.
   */
  harvest?: McpHarvestStore;
  /**
   * Whether a write shows up in the CLI's folder FACTS afterwards. True models
   * claude, whose disabled list is a file geniro reads back; false models
   * cursor, whose only evidence is the next listing — so the service's own
   * record of what it just wrote is all there is.
   */
  recordsFacts?: boolean;
  /**
   * What a single-server dial reports, or null for a CLI that has no such
   * command. Defaults to null — the pre-probe behaviour, so every other case
   * keeps exercising the `unknown` fallback.
   */
  probeHealth?: AgentMcpServerHealth | null;
  /** Make the probe THROW, to drive the after-the-write degrade path. */
  probeThrows?: 'sync' | 'async';
  /**
   * Whether the CLI held a needs-auth record for the server, or a clear that
   * THROWS. Defaults to false — a CLI that keeps no such record.
   */
  forgotNeedsAuth?: boolean | 'throws';
  /** How far this CLI's MCP changes reach. Defaults to one folder, per profile. */
  changeReach?: AdapterConfig['mcp']['changeReach'];
  /**
   * The repository each folder belongs to; a folder not listed is its own, and
   * one mapped to `'throws'` makes the read reject.
   */
  repositories?: Readonly<Record<string, string>>;
  /** What copying a plugin server answers. Defaults to a fresh write. */
  copyResult?: AgentMcpPluginCopyResult;
  /** Make the copy REJECT, as a write the filesystem refused would. */
  copyThrows?: Error;
  /** What a config write or an add answers. Defaults to a fresh write. */
  writeResult?: AgentMcpConfigWriteResult;
  /** Make a config write or an add REJECT. */
  writeThrows?: Error;
  /** What an account's files define its servers as. Defaults to nothing. */
  sources?: (configDir: string | null) => AgentMcpServerSource[];
}

function harness(
  impl: (input: {
    cwd: string;
    configDir?: string | null;
  }) => Promise<AgentMcpServer[]>,
  options: HarnessOptions = {},
): Harness {
  const {
    version = '2.1.220',
    accountConnectorPrefix = null,
    accounts: withAccounts = false,
    facts,
    toggleUnavailableReason = null,
    approveUnavailableReason = null,
    turnToggleUnavailableReason = null,
    harvest = emptyHarvest(),
    recordsFacts = true,
    probeHealth = null,
    probeThrows,
    forgotNeedsAuth = false,
    changeReach = {
      toggle: { where: 'folder', perProfile: true },
      signIn: { where: 'folder', perProfile: true },
    },
    repositories = {},
    copyResult = { ok: true, name: 'datadog', changed: true },
    copyThrows,
    writeResult = { ok: true, changed: true },
    writeThrows,
    sources = () => [],
  } = options;
  const writeMcpConfigDocument = vi.fn(() =>
    writeThrows ? Promise.reject(writeThrows) : Promise.resolve(writeResult),
  );
  const addMcpServer = vi.fn(() =>
    writeThrows ? Promise.reject(writeThrows) : Promise.resolve(writeResult),
  );
  // The fixtures speak in plain server arrays; the adapter contract is the
  // discriminated result, so wrap here rather than in every case.
  const listMcpServers = vi.fn(
    (input: { cwd: string; configDir?: string | null }) =>
      impl(input).then((servers) => ({ ok: true as const, servers })),
  );
  // The adapter's OWN state, mutated by `setMcpServerEnabled` — the same
  // relationship the real one has with the CLI's config file, so a toggle the
  // service refuses cannot silently look like it landed.
  const off = new Set(facts?.disabled ?? []);
  const readMcpFolderFacts = vi.fn(() =>
    Promise.resolve({
      configured: facts?.configured ?? [],
      disabled: [...off],
      lockedOff: facts?.lockedOff ?? [],
      origins: facts?.origins ?? {},
      interactiveOnlyNote: facts?.interactiveOnlyNote ?? null,
      plugins: facts?.plugins ?? [],
    }),
  );
  const setMcpServerEnabled = vi.fn(
    (_cwd: string, server: string, enabled: boolean) => {
      if (recordsFacts) {
        if (enabled) {
          off.delete(server);
        } else {
          off.add(server);
        }
      }
      return Promise.resolve();
    },
  );
  const forgetMcpNeedsAuth = vi.fn((input: { servers: readonly string[] }) => {
    if (forgotNeedsAuth === 'throws') {
      throw new Error('the record could not be rewritten');
    }
    return Promise.resolve(forgotNeedsAuth ? [...input.servers] : []);
  });
  const readMcpServerHealth = vi.fn(() => {
    if (probeThrows === 'sync') {
      throw new Error('probe blew up before returning a promise');
    }
    if (probeThrows === 'async') {
      return Promise.reject(new Error('probe rejected'));
    }
    return Promise.resolve(probeHealth);
  });
  const adapter = {
    listMcpServers,
    readMcpServerHealth,
    forgetMcpNeedsAuth,
    mcpRepositoryKey: (cwd: string) =>
      repositories[cwd] === 'throws'
        ? Promise.reject(new Error('not a repository'))
        : Promise.resolve(repositories[cwd] ?? cwd),
    getConfig: () => ({
      mcp: {
        listingUnavailableReason: null,
        accountConnectorPrefix,
        accountConnections: {
          account: 'Claude',
          connectors: 'claude.ai connectors',
          single: null,
        },
        toggleUnavailableReason,
        approveUnavailableReason,
        turnToggleUnavailableReason,
        userDisabledReason: 'you switched it off yourself',
        changeReach,
      },
    }),
    readMcpServerSources: (input: { configDir: string | null }) =>
      Promise.resolve({ sources: sources(input.configDir), unreadable: [] }),
    readMcpFolderFacts,
    setMcpServerEnabled,
    copyPluginMcpServer: vi.fn(() =>
      copyThrows ? Promise.reject(copyThrows) : Promise.resolve(copyResult),
    ),
    readMcpConfigDocument: vi.fn(() =>
      Promise.resolve({
        servers: { a: { command: 'x' } },
        path: '/p/.claude.json',
        version: 'sha256:v',
        unavailableReason: null,
      }),
    ),
    writeMcpConfigDocument,
    addMcpServer,
  } as unknown as AgentAdapter;
  const registry = {
    for: () => adapter,
  } as unknown as AgentAdapterRegistry;
  let now = 1_000;
  // Real, not a double: the toggle marks a folder's sessions stale, and the
  // count it gets back is what the tests below observe.
  const sessions = new AgentSessionRegistry();
  const accounts = new AccountConnections(registry, {
    file: join(realDir(), 'account-connections.json'),
    now: () => now,
  });
  const service = new AgentMcpService(
    registry,
    new ProcessRegistry(),
    new AgentVersionService(),
    harvest,
    sessions,
    {
      ...(withAccounts ? { accounts } : {}),
      memory: new ConnectionMemory({ file: join(realDir(), 'memory.json') }),
      now: () => now,
      resolveVersionFn: () => Promise.resolve(version),
      // Never the default: that resolves under the real userData dir, so a
      // folder-independent read in a spec would create a directory in the
      // user's own data.
      folderlessDir: join(realDir(), 'folderless'),
    },
  );
  return {
    service,
    accounts,
    sessions,
    harvest,
    listMcpServers,
    readMcpFolderFacts,
    setMcpServerEnabled,
    readMcpServerHealth,
    forgetMcpNeedsAuth,
    writeMcpConfigDocument,
    addMcpServer,
    setNow: (ms) => {
      now = ms;
    },
  };
}

const DATADOG_PLUGIN = {
  name: 'datadog',
  enabledHere: true,
  servers: [
    {
      name: 'datadog',
      id: 'plugin-datadog-datadog',
      transport: 'http' as const,
      target: 'https://${DD_MCP_DOMAIN:-not-setup}/v1/mcp',
      copiedAs: null,
    },
  ],
  variables: [],
};

describe('AgentMcpService.list', () => {
  it('answers every row whether a team member can switch it off for its own turns — the CLI’s reason first, else the row’s', async () => {
    const cwd = realDir();
    const rows = (): Promise<AgentMcpServer[]> =>
      Promise.resolve([
        server('codegraph'),
        {
          ...server('cua_repl'),
          turnToggleUnavailableReason: 'comes with a plugin',
        },
      ]);
    const rowLevel = await harness(rows).service.list(AgentKind.Codex, cwd);
    expect(
      rowLevel.servers.map((row) => [
        row.name,
        row.turnToggleUnavailableReason,
      ]),
    ).toEqual([
      ['codegraph', null],
      ['cua_repl', 'comes with a plugin'],
    ]);

    const cliLevel = await harness(rows, {
      turnToggleUnavailableReason: 'this CLI has no per-turn switch',
    }).service.list(AgentKind.Codex, realDir());
    expect(
      cliLevel.servers.map((row) => row.turnToggleUnavailableReason),
    ).toEqual([
      'this CLI has no per-turn switch',
      'this CLI has no per-turn switch',
    ]);
  });

  it('tells one server of two accounts by its definition alone, keeps that definition to itself, and takes the user’s word over its own', async () => {
    const work = realDir();
    const cwd = realDir();
    const { service } = harness(
      ({ configDir }) =>
        Promise.resolve([
          server(configDir === work ? 'tickets' : 'linear'),
          server('own'),
        ]),
      {
        sources: (configDir) =>
          [configDir === work ? 'tickets' : 'linear', 'own'].map((name) => ({
            name,
            scope: name === 'own' ? 'project' : 'user',
            folder: name === 'own' ? cwd : null,
            file: null,
            definition: {
              url: 'https://mcp.example.com',
              headers: {
                Authorization:
                  name === 'own' ? `key-${configDir}` : 'shared-key',
              },
            },
          })),
      },
    );
    const read = async (): Promise<(boolean | undefined)[]> => {
      const [main, other] = await Promise.all([
        service.list(AgentKind.Claude, cwd),
        service.list(AgentKind.Claude, cwd, { configDir: work }),
      ]);
      expect(JSON.stringify([main, other])).not.toContain('key-');
      expect(JSON.stringify([main, other])).not.toContain('shared-key');
      return main.servers.map(
        (row, at) => row.sameKey === other.servers[at]!.sameKey,
      );
    };
    expect(await read()).toEqual([true, false]);
    expect(
      (await service.list(AgentKind.Claude, cwd)).servers.map(
        ({ inUserConfig }) => inUserConfig,
      ),
    ).toEqual([true, false]);

    const pair = (one: string, two: string): ConnectionRef[] => [
      { agent: AgentKind.Claude, configDir: null, name: one },
      { agent: AgentKind.Claude, configDir: work, name: two },
    ];
    service.saySame(pair('linear', 'tickets'), false);
    service.saySame(pair('own', 'own'), true);
    expect(await read()).toEqual([false, true]);

    expect(() =>
      service.saySame(
        [
          { agent: AgentKind.Claude, configDir: null, name: 'linear' },
          { agent: AgentKind.Claude, configDir: null, name: 'own' },
        ],
        true,
      ),
    ).toThrow('two MCP servers of one account are never one');
  });

  it('serves a second read of the same folder from cache', async () => {
    const cwd = realDir();
    const { service, listMcpServers } = harness(() =>
      Promise.resolve([server('a')]),
    );

    await service.list(AgentKind.Claude, cwd);
    await service.list(AgentKind.Claude, cwd);

    // Asking twice means health-checking the user's servers twice.
    expect(listMcpServers).toHaveBeenCalledTimes(1);
  });

  it('does NOT serve one config directory’s rows for another', async () => {
    // The configDir half of the key, and the whole reason the dimension
    // exists: two team members pointed at different plugin directories are
    // MEANT to differ, so sharing a cache entry would show one member's tools
    // under the other's name — wrong, not merely stale.
    const cwd = realDir();
    const pluginA = realDir();
    const pluginB = realDir();
    const { service, listMcpServers } = harness((input) =>
      Promise.resolve([
        server(input.configDir === pluginA ? 'from-a' : 'from-b'),
      ]),
    );

    const a = await service.list(AgentKind.Claude, cwd, {
      configDir: pluginA,
    });
    const b = await service.list(AgentKind.Claude, cwd, {
      configDir: pluginB,
    });

    expect(a.servers.map((s) => s.name)).toEqual(['from-a']);
    expect(b.servers.map((s) => s.name)).toEqual(['from-b']);
    expect(listMcpServers).toHaveBeenCalledTimes(2);
  });

  it('does NOT serve a plugin-less listing for one carrying a plugin', async () => {
    // The absent case specifically: `undefined` and a real path must not
    // collapse onto one key, or the inspector's first member would poison the
    // panel's own folder listing.
    const cwd = realDir();
    const plugin = realDir();
    const { service, listMcpServers } = harness((input) =>
      Promise.resolve([server(input.configDir ? 'with-plugin' : 'bare')]),
    );

    const bare = await service.list(AgentKind.Claude, cwd);
    const withPlugin = await service.list(AgentKind.Claude, cwd, {
      configDir: plugin,
    });

    expect(bare.servers.map((s) => s.name)).toEqual(['bare']);
    expect(withPlugin.servers.map((s) => s.name)).toEqual(['with-plugin']);
    expect(listMcpServers).toHaveBeenCalledTimes(2);
  });

  it('REFUSES an unusable config directory instead of asking the CLI', async () => {
    // The whole point of validating: the CLI ignores a bad --plugin-dir
    // silently (exit 0, "No MCP servers configured"), so passing it through
    // would render as "this member has no MCP servers" — indistinguishable from
    // the truth. Delete the guard in `list` and this is what stops being true.
    const { service, listMcpServers } = harness(() =>
      Promise.resolve([server('a')]),
    );

    await expect(
      service.list(AgentKind.Claude, realDir(), {
        configDir: join(realDir(), 'no-such-plugin'),
      }),
    ).rejects.toMatchObject({ errorCode: 'INVALID_CONFIG_DIR' });
    // ...and it never reached the CLI, so nothing was health-checked.
    expect(listMcpServers).not.toHaveBeenCalled();
  });

  it('refuses a RELATIVE config directory', async () => {
    const { service, listMcpServers } = harness(() =>
      Promise.resolve([server('a')]),
    );

    await expect(
      service.list(AgentKind.Claude, realDir(), { configDir: 'plugins/x' }),
    ).rejects.toMatchObject({ errorCode: 'INVALID_CONFIG_DIR' });
    expect(listMcpServers).not.toHaveBeenCalled();
  });

  it('answers a null cwd in its own empty folder, not the daemon’s', async () => {
    // The team editor has no folder. A null cwd must still reach the
    // adapter with a REAL directory — one geniro owns and keeps empty, so the
    // answer is the folder-independent set rather than whatever project
    // config happens to sit in the daemon's own working directory.
    const seen: string[] = [];
    const { service } = harness((input) => {
      seen.push(input.cwd);
      return Promise.resolve([server('global')]);
    });

    const result = await service.list(AgentKind.Claude, null);

    expect(result.servers.map((s) => s.name)).toEqual(['global']);
    expect(seen).toHaveLength(1);
    expect(isAbsolute(seen[0]!)).toBe(true);
    expect(seen[0]).not.toBe(process.cwd());
    // The directory must EXIST — asserting only the absence of a `.mcp.json`
    // would also hold for a path that was never created, so deleting the
    // mkdirSync would stay green while production spawned the CLI with an
    // ENOENT cwd.
    expect(existsSync(seen[0]!)).toBe(true);
    expect(statSync(seen[0]!).isDirectory()).toBe(true);
    // And it really is empty — a project `.mcp.json` there would leak one
    // folder's servers into every builder listing.
    expect(existsSync(join(seen[0]!, '.mcp.json'))).toBe(false);
  });

  it('does NOT serve one folder’s rows for another folder', async () => {
    // The cwd half of the key. Without it the panel shows folder A's servers
    // while the user is looking at folder B — wrong, not merely stale.
    const dirA = realDir();
    const dirB = realDir();
    const { service, listMcpServers } = harness((input) =>
      Promise.resolve([server(input.cwd === dirA ? 'from-a' : 'from-b')]),
    );

    const a = await service.list(AgentKind.Claude, dirA);
    const b = await service.list(AgentKind.Claude, dirB);

    expect(a.servers.map((s) => s.name)).toEqual(['from-a']);
    expect(b.servers.map((s) => s.name)).toEqual(['from-b']);
    expect(listMcpServers).toHaveBeenCalledTimes(2);
  });

  it('does NOT serve one agent’s rows for another agent', async () => {
    const cwd = realDir();
    const seen: AgentKind[] = [];
    const listMcpServers = vi.fn(() =>
      Promise.resolve({ ok: true as const, servers: [server('x')] }),
    );
    const registry = {
      for: (kind: AgentKind) => {
        seen.push(kind);
        return {
          listMcpServers,
          getConfig: () => ({
            mcp: {
              listingUnavailableReason: null,
              toggleUnavailableReason: null,
              notInToggleableScopeReason: 'not a project server',
              userDisabledReason: 'you switched it off yourself',
              changeReach: {
                toggle: { where: 'folder', perProfile: true },
                signIn: { where: 'folder', perProfile: true },
              },
            },
          }),
          readMcpServerSources: () =>
            Promise.resolve({ sources: [], unreadable: [] }),
          readMcpFolderFacts: () =>
            Promise.resolve({
              disabled: [],
              lockedOff: [],
              origins: {},
              interactiveOnlyNote: null,
              plugins: [],
            }),
        } as unknown as AgentAdapter;
      },
    } as unknown as AgentAdapterRegistry;
    const service = new AgentMcpService(
      registry,
      new ProcessRegistry(),
      new AgentVersionService(),
      emptyHarvest(),
      new AgentSessionRegistry(),
      {
        resolveVersionFn: () => Promise.resolve('1'),
      },
    );

    await service.list(AgentKind.Claude, cwd);
    await service.list(AgentKind.CursorAgent, cwd);

    expect(seen).toEqual([AgentKind.Claude, AgentKind.CursorAgent]);
    expect(listMcpServers).toHaveBeenCalledTimes(2);
  });

  it('re-asks after the binary version changes', async () => {
    // A CLI upgrade can reword the output the parser reads, so a listing is
    // only reusable while the binary that produced it is.
    const cwd = realDir();
    const listMcpServers = vi.fn(() =>
      Promise.resolve({ ok: true as const, servers: [server('a')] }),
    );
    const registry = {
      for: () =>
        ({
          listMcpServers,
          getConfig: () => ({
            mcp: {
              listingUnavailableReason: null,
              toggleUnavailableReason: null,
              notInToggleableScopeReason: 'not a project server',
              userDisabledReason: 'you switched it off yourself',
              changeReach: {
                toggle: { where: 'folder', perProfile: true },
                signIn: { where: 'folder', perProfile: true },
              },
            },
          }),
          readMcpServerSources: () =>
            Promise.resolve({ sources: [], unreadable: [] }),
          readMcpFolderFacts: () =>
            Promise.resolve({
              disabled: [],
              lockedOff: [],
              origins: {},
              interactiveOnlyNote: null,
              plugins: [],
            }),
        }) as unknown as AgentAdapter,
    } as unknown as AgentAdapterRegistry;
    let version = '2.1.220';
    const service = new AgentMcpService(
      registry,
      new ProcessRegistry(),
      new AgentVersionService(),
      emptyHarvest(),
      new AgentSessionRegistry(),
      {
        resolveVersionFn: () => Promise.resolve(version),
      },
    );

    await service.list(AgentKind.Claude, cwd);
    version = '2.2.0';
    await service.list(AgentKind.Claude, cwd);

    expect(listMcpServers).toHaveBeenCalledTimes(2);
  });

  it('re-asks immediately when the caller asks for a refresh', async () => {
    // The Refresh control's whole job: nothing else re-dials a server that has
    // since come back up.
    const cwd = realDir();
    const { service, listMcpServers } = harness(() =>
      Promise.resolve([server('a')]),
    );

    await service.list(AgentKind.Claude, cwd);
    await service.list(AgentKind.Claude, cwd, { refresh: true });

    expect(listMcpServers).toHaveBeenCalledTimes(2);
  });

  it('coalesces concurrent reads of one key onto ONE listing', async () => {
    // Asking twice at once would health-check — and so launch — the user's own
    // MCP servers twice over.
    const cwd = realDir();
    let release!: (servers: AgentMcpServer[]) => void;
    const { service, listMcpServers } = harness(
      () =>
        new Promise<AgentMcpServer[]>((resolve) => {
          release = resolve;
        }),
    );

    const first = service.list(AgentKind.Claude, cwd);
    const second = service.list(AgentKind.Claude, cwd);
    await whenCalled(listMcpServers);

    // Asserted BEFORE releasing: with single-flight gone the second call would
    // overwrite `release`, `first` would never settle, and this pin would die
    // on a timeout instead of reporting the coalescing failure.
    expect(listMcpServers).toHaveBeenCalledTimes(1);
    release([server('a')]);
    expect(await first).toEqual(await second);
  });

  it('answers a slow cold dial with `pending` instead of holding the request open', async () => {
    // The cold read STARTS the user's own MCP servers to health-check them —
    // 6.7s here against nine, bounded only by the slowest, up to the CLI's
    // whole 45s listing timeout. Awaiting that gave the panel a spinner and
    // nothing else, and gave it to a cursor scope EVERY time: the `mcp_servers`
    // event has one producer (claude's `system/init`), so no cursor folder ever
    // has a harvest to answer from.
    vi.useFakeTimers();
    const cwd = realDir();
    let release!: (servers: AgentMcpServer[]) => void;
    const { service } = harness(
      () =>
        new Promise<AgentMcpServer[]>((resolve) => {
          release = resolve;
        }),
    );

    const asked = service.list(AgentKind.Claude, cwd);
    await vi.advanceTimersByTimeAsync(400);
    const first = await asked;

    expect(first.pending).toBe(true);
    expect(first.servers).toEqual([]);
    // Empty rows here are NOT "this folder has no servers" — `pending` is what
    // keeps those two apart on the wire.
    expect(first.unavailableReason).toBeNull();

    // The dial kept going behind the answer; the next ask collects it.
    release([server('sentry')]);
    await vi.advanceTimersByTimeAsync(0);
    const second = await service.list(AgentKind.Claude, cwd);

    expect(second.pending).toBe(false);
    expect(second.servers.map((s) => s.name)).toEqual(['sentry']);
  });

  it('keeps showing the folder’s last servers while a lapsed reading is re-dialled', async () => {
    // The reported wait: the panel opened on a bare spinner for as long as the
    // dial took — 8s against nine servers, up to the CLI's whole 45s deadline
    // when one hangs. The previous reading is not fresher information, but the
    // alternative is NO information for the duration, so it is painted with
    // `pending` saying what it is.
    vi.useFakeTimers();
    const cwd = realDir();
    let calls = 0;
    let releaseRedial!: (servers: AgentMcpServer[]) => void;
    const { service, setNow } = harness(() => {
      calls += 1;
      return calls === 1
        ? Promise.resolve([server('codegraph'), server('ticktick')])
        : new Promise<AgentMcpServer[]>((resolve) => {
            releaseRedial = resolve;
          });
    });

    const warm = await service.list(AgentKind.Claude, cwd);
    expect(warm.servers.map((s) => s.name)).toEqual(['codegraph', 'ticktick']);

    // The reading lapses, so the next ask is a cold dial — and this one hangs.
    setNow(1_000 + 6 * 60_000);
    const asked = service.list(AgentKind.Claude, cwd);
    await vi.advanceTimersByTimeAsync(400);
    const stale = await asked;

    expect(stale.pending).toBe(true);
    // The rows the user was looking at a moment ago, rather than an empty
    // panel — this is the whole fix.
    expect(stale.servers.map((s) => s.name)).toEqual(['codegraph', 'ticktick']);

    releaseRedial([server('codegraph')]);
    await vi.advanceTimersByTimeAsync(0);
    const settled = await service.list(AgentKind.Claude, cwd);

    expect(settled.pending).toBe(false);
    expect(settled.servers.map((s) => s.name)).toEqual(['codegraph']);
  });

  it('paints a REFRESH from the harvest while the re-dial runs', async () => {
    // Reconnect re-dials every server the folder loads — ~1.1s each, so ~30s on
    // a 47-server profile — and until this, a folder with no cached reading
    // showed nothing at all for that whole stretch. The harvest is what the
    // CLI's own `/mcp` is instant off: a turn's `system/init` names every server
    // it loaded, including the account connectors and plugins that appear in no
    // file this daemon can read.
    vi.useFakeTimers();
    const cwd = realDir();
    // Recorded, then aged well past the store's own bound. That bound stops a
    // harvest ANSWERING — shadowing a live read nobody then re-checks — and a
    // placeholder shadows nothing, so it must not apply here. Without the
    // distinction this reached the wrong decision by ten minutes: a folder
    // whose last turn was half an hour ago fell back to the handful of servers
    // its config names, with the complete set sitting on disk.
    let clock = 0;
    const harvest = new McpHarvestStore({
      file: join(realDir(), 'mcp-harvest.json'),
      now: () => clock,
    });
    harvest.record('claude', cwd, null, [server('gmail'), server('slack')]);
    clock = 60 * 60 * 1000;
    expect(harvest.get('claude', cwd, null)).toBeNull();

    const { service } = harness(() => new Promise<AgentMcpServer[]>(() => {}), {
      harvest,
    });

    const asked = service.list(AgentKind.Claude, cwd, { refresh: true });
    await vi.advanceTimersByTimeAsync(400);
    const first = await asked;

    // Painted, not ANSWERED: the dial is still the thing that will settle this,
    // which is what keeps Reconnect meaningful for a server that has since
    // recovered.
    expect(first.pending).toBe(true);
    expect(first.servers.map((s) => s.name)).toEqual(['gmail', 'slack']);
  });

  it('paints the UNION of everything known, so the list cannot grow', async () => {
    // REPORTED as the panel showing a short list that then expands once the
    // dial lands. Each source is partial and none contains the others — the
    // harvest holds what the last turn loaded (account connectors and plugins,
    // which appear in no readable file), the config holds definitions the last
    // turn may predate — so taking the first non-null paints the smaller set
    // and the reader watches rows appear under them. Growing is the one shape
    // to avoid: a settled-looking list is one somebody acts on.
    vi.useFakeTimers();
    const cwd = realDir();
    const harvest = emptyHarvest();
    harvest.record('claude', cwd, null, [server('gmail')]);
    const { service } = harness(() => new Promise<AgentMcpServer[]>(() => {}), {
      facts: { configured: ['codegraph'] },
      harvest,
    });

    // Through Reconnect, which is where the union is visible at all: a fresh
    // harvest ANSWERS an ordinary read outright, and only a refresh forces the
    // dial that leaves the panel painting while it runs.
    const asked = service.list(AgentKind.Claude, cwd, { refresh: true });
    await vi.advanceTimersByTimeAsync(400);
    const first = await asked;

    expect(first.pending).toBe(true);
    expect([...first.servers.map((s) => s.name)].sort()).toEqual([
      'codegraph',
      'gmail',
    ]);
  });

  it('fills a cold panel from the config while the dial is still running', async () => {
    // The dial STARTS every server it lists, measured at ~1.1s each — 17s on a
    // 15-server profile, 27s on a 47-server one — and for that whole stretch
    // the panel used to have nothing to draw. The config already names them, so
    // the rows are there from the first answer and the wait is spent watching
    // them settle rather than watching a spinner over an empty box.
    vi.useFakeTimers();
    const cwd = realDir();
    const { service } = harness(() => new Promise<AgentMcpServer[]>(() => {}), {
      facts: { configured: ['sentry', 'codegraph'] },
    });

    const asked = service.list(AgentKind.Claude, cwd);
    await vi.advanceTimersByTimeAsync(400);
    const first = await asked;

    expect(first.pending).toBe(true);
    expect(first.servers.map((s) => s.name)).toEqual(['sentry', 'codegraph']);
    // `loading` and not a guessed health: the name is all the config knows, and
    // claiming `connected` for a server nobody has dialled is the confident lie
    // the whole ok/err split exists to prevent.
    expect(first.servers.map((s) => s.status)).toEqual(['loading', 'loading']);
    expect(first.unavailableReason).toBeNull();
  });

  it('does not invent rows once the dial has settled on none', async () => {
    // The config names a server the CLI then reported as absent — switched off
    // outside geniro, or removed since. A settled empty answer is the real
    // "this folder loads none", so the placeholder must give way to it rather
    // than putting the row back for the rest of the TTL.
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([]), {
      facts: { configured: ['sentry'] },
    });

    const listing = await service.list(AgentKind.Claude, cwd);

    expect(listing.pending).toBe(false);
    expect(listing.servers).toEqual([]);
  });

  it('still shows an empty panel for a folder nothing has ever read', async () => {
    // The stale paint must not invent rows: with no previous reading there is
    // genuinely nothing to show, and `pending` is what keeps that apart from
    // "this folder has no servers".
    vi.useFakeTimers();
    const cwd = realDir();
    const { service } = harness(() => new Promise<AgentMcpServer[]>(() => {}));

    const asked = service.list(AgentKind.Claude, cwd);
    await vi.advanceTimersByTimeAsync(400);
    const first = await asked;

    expect(first.pending).toBe(true);
    expect(first.servers).toEqual([]);
    expect(first.unavailableReason).toBeNull();
  });

  it('hands the next ask the failure the deferred dial produced', async () => {
    // A dial that misses the budget finishes with nobody awaiting it, and a
    // FAILED one is deliberately never cached — so its verdict has to survive
    // to the ask that comes back for it, or it is lost outright. Lost, the
    // caller is told `pending` again, is never told what went wrong, and its
    // retry starts yet another cold dial of the user's own MCP servers.
    vi.useFakeTimers();
    const cwd = realDir();
    let fail!: (err: Error) => void;
    const { service } = harness(
      () =>
        new Promise<AgentMcpServer[]>((_resolve, reject) => {
          fail = reject;
        }),
    );

    const asked = service.list(AgentKind.Claude, cwd);
    await vi.advanceTimersByTimeAsync(400);
    expect((await asked).pending).toBe(true);

    // The dial ends badly, well after the request that started it was answered.
    fail(new Error('mcp list timed out'));
    await vi.advanceTimersByTimeAsync(0);

    const collected = service.list(AgentKind.Claude, cwd);
    await vi.advanceTimersByTimeAsync(400);
    const listing = await collected;

    expect(listing.pending).toBe(false);
    expect(listing.unavailableReason).toBe(
      'could not read MCP servers — mcp list timed out',
    );
  });

  it('a concurrent refresh joins the read already running', async () => {
    // A double-clicked Refresh must not spawn a second health check.
    const cwd = realDir();
    let release!: (servers: AgentMcpServer[]) => void;
    const { service, listMcpServers } = harness(
      () =>
        new Promise<AgentMcpServer[]>((resolve) => {
          release = resolve;
        }),
    );

    const first = service.list(AgentKind.Claude, cwd, { refresh: true });
    const second = service.list(AgentKind.Claude, cwd, { refresh: true });
    await whenCalled(listMcpServers);

    expect(listMcpServers).toHaveBeenCalledTimes(1);
    release([server('a')]);
    await Promise.all([first, second]);
  });

  it('degrades to a stated failure when the adapter rejects', async () => {
    // This feeds a panel — a broken CLI must cost the list, not the request.
    // It must NOT come back as a bare empty list either: that is the shape the
    // panel renders as "No servers", i.e. a claim about the user's config.
    const cwd = realDir();
    const { service } = harness(() => Promise.reject(new Error('boom')));

    const result = await service.list(AgentKind.Claude, cwd);

    expect(result.servers).toEqual([]);
    expect(result.unavailableReason).not.toBeNull();
  });

  it('does not remember a failed listing as “this folder has no servers”', async () => {
    // The failure degrades the RESPONSE, but it must not be written into the
    // freshness cache: "no servers" is a claim about the user's configuration,
    // and caching it turns one transient failure into five minutes of a panel
    // asserting something untrue with no automatic path back.
    const cwd = realDir();
    let attempt = 0;
    const { service, listMcpServers } = harness(() => {
      attempt += 1;
      return attempt === 1
        ? Promise.reject(new Error('boom'))
        : Promise.resolve([server('sentry')]);
    });

    await service.list(AgentKind.Claude, cwd);
    const second = await service.list(AgentKind.Claude, cwd);

    expect(listMcpServers).toHaveBeenCalledTimes(2);
    expect(second.servers.map((s) => s.name)).toEqual(['sentry']);
  });

  it('survives an adapter that throws before returning a promise', async () => {
    // Same contract as the rejected-promise case, and the same reason: this
    // read feeds a panel, so a misbehaving adapter must cost the list and
    // never the request. A synchronous throw walks straight past a bare
    // `.catch` on the call's result.
    const cwd = realDir();
    const { service } = harness(() => {
      throw new Error('boom');
    });

    const result = await service.list(AgentKind.Claude, cwd);

    expect(result.servers).toEqual([]);
    // The thrown message is CARRIED, not replaced. This arm only fires when an
    // adapter broke its contract, which is exactly when the flat sentence
    // leaves nobody able to tell a missing binary from a deadline — the panel
    // is the only place it surfaces and it has room for the line.
    expect(result.unavailableReason).toContain('boom');
  });

  it('carries an adapter’s declared absence through instead of asking it', async () => {
    // "This folder has no servers" and "this CLI cannot tell us" are both an
    // empty list. The reason is what keeps them distinguishable WITHOUT any
    // reader branching on which CLI it is holding — and a CLI that cannot
    // answer must not be spawned to prove it.
    const cwd = realDir();
    const listMcpServers = vi.fn(() =>
      Promise.resolve({ ok: true as const, servers: [] }),
    );
    const registry = {
      for: () =>
        ({
          listMcpServers,
          getConfig: () => ({
            mcp: { listingUnavailableReason: 'no listing on this CLI yet' },
          }),
        }) as unknown as AgentAdapter,
    } as unknown as AgentAdapterRegistry;
    const service = new AgentMcpService(
      registry,
      new ProcessRegistry(),
      new AgentVersionService(),
      emptyHarvest(),
      new AgentSessionRegistry(),
      { resolveVersionFn: () => Promise.resolve('1') },
    );

    await expect(service.list(AgentKind.CursorAgent, cwd)).resolves.toEqual({
      servers: [],
      unavailableReason: 'no listing on this CLI yet',
      // A settled refusal, not a read in progress — there is nothing to wait
      // for, so telling the caller to ask again would loop it forever.
      pending: false,
      // The folder was never read, so no plugin is claimed either way.
      plugins: [],
    });
    expect(listMcpServers).not.toHaveBeenCalled();
  });

  it('BOTH shipped adapters list AND switch, so no row is born with a padlock', async () => {
    // Pins the two REAL adapters, not a fixture, so the panel's copy follows
    // the CLIs. This assertion has now been inverted twice, and each time
    // because a declared absence was a measurement nobody re-took: cursor's
    // listing was declared impossible until `cursor-agent mcp list` turned out
    // to exist, and its TOGGLE was declared impossible on the reading that
    // `mcp enable|disable` write a global config — refuted against
    // 2026.08.11-e8db854, where they write `mcp-disabled.json` under the
    // folder's own project key (`cursor-acp.const.ts` carries the capture).
    //
    // A non-null reason on either adapter is what put a padlock on every row
    // of the panel while the user's own Cursor UI offered live switches for
    // the same servers, so both are asserted: reading one field alone would
    // not notice the other regressing.
    const { ClaudeAdapter } = await import('../adapters/claude/claude.adapter');
    const { CursorAcpAdapter } =
      await import('../adapters/cursor-acp/cursor-acp.adapter');

    for (const mcp of [
      new ClaudeAdapter().getConfig().mcp,
      new CursorAcpAdapter({
        vocabularyStore: freshVocabularyStore(),
      }).getConfig().mcp,
    ]) {
      expect(mcp.listingUnavailableReason).toBeNull();
      expect(mcp.toggleUnavailableReason).toBeNull();
    }
  });

  it('carries each row’s scope, and names the user server a folder displaced', async () => {
    // The listing is one row per NAME because the CLI merges its scopes that
    // way, so without this the panel could only ever say "codegraph needs
    // approval" about a server the reader has working at user level — with
    // nothing on screen to say the two are different servers.
    const cwd = realDir();
    const { service } = harness(
      () => Promise.resolve([server('linear'), server('codegraph')]),
      {
        facts: {
          origins: {
            linear: { scope: 'user', shadowsUser: false },
            codegraph: { scope: 'workspace', shadowsUser: true },
          },
        },
      },
    );

    const listing = await service.list(AgentKind.CursorAgent, cwd);

    expect(
      listing.servers.map((row) => [row.name, row.scope, row.shadowsUser]),
    ).toEqual([
      ['linear', 'user', false],
      ['codegraph', 'workspace', true],
    ]);
  });

  it('leaves a row the adapter could not place UNSTATED, never guessed', async () => {
    // claude's case today: four scopes, none of them printed by its listing.
    // A guessed label is worse than none, because the label's whole job is to
    // explain a surprise and a wrong one manufactures another.
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([server('mystery')]));

    const listing = await service.list(AgentKind.Claude, cwd);

    expect(listing.servers[0]?.scope).toBe('unknown');
    expect(listing.servers[0]?.shadowsUser).toBe(false);
  });

  it('prefers the FOLDER’s interactive-only note over the config’s static one', async () => {
    // cursor's own-app-only servers are its installed PLUGINS, a set that
    // varies per machine, so no string in `getConfig()` could name them. A CLI
    // whose gap is two fixed built-ins keeps its static sentence — which is
    // what the null case below leaves standing.
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([server('a')]), {
      facts: {
        interactiveOnlyNote: 'cursor also loads datadog from plugins',
        plugins: [DATADOG_PLUGIN],
      },
    });

    const listing = await service.list(AgentKind.CursorAgent, cwd);

    expect(listing.interactiveOnlyNote).toBe(
      'cursor also loads datadog from plugins',
    );
    // The plugins behind the note ride the same answer, so the panel can offer
    // to copy a server rather than only say one is missing.
    expect(listing.plugins).toEqual([DATADOG_PLUGIN]);
  });

  it('answers the approve question on EVERY row, not just the unapproved ones', async () => {
    // The rule `signInUnavailableReason` already follows, and it exists so the
    // renderer never infers a capability from a status: a row that gains
    // `pending` on the next read must not be the first row to learn whether
    // this CLI can approve.
    const cwd = realDir();
    const { service } = harness(
      () =>
        Promise.resolve([
          server('healthy'),
          {
            name: 'unapproved',
            target: null,
            transport: null,
            status: 'pending' as const,
            detail: '(needs approval)',
          },
        ]),
      { approveUnavailableReason: 'claude approves in its own /mcp screen' },
    );

    const listing = await service.list(AgentKind.Claude, cwd);

    expect(listing.servers.map((row) => row.approveUnavailableReason)).toEqual([
      'claude approves in its own /mcp screen',
      'claude approves in its own /mcp screen',
    ]);
  });

  it('marks a row the CLI itself reported as switched off, even where geniro cannot switch', async () => {
    // `cursor-agent mcp disable` is real and reachable, and the wire flag asks
    // whether the NEXT TURN will leave the server out — whoever switched it
    // off. Hardcoding `false` for a CLI geniro cannot toggle renders a
    // switched-off server as on, which is the panel contradicting the run.
    const cwd = realDir();
    const { service } = harness(
      () =>
        Promise.resolve([
          {
            name: 'off-srv',
            target: null,
            transport: null,
            status: 'disabled' as const,
            detail: null,
          },
        ]),
      { toggleUnavailableReason: 'cursor-agent cannot switch these' },
    );

    const listing = await service.list(AgentKind.CursorAgent, cwd);

    expect(listing.servers[0]?.disabled).toBe(true);
    expect(listing.servers[0]?.toggleUnavailableReason).toBe(
      'cursor-agent cannot switch these',
    );
  });

  it('keeps a row’s OWN reasons, and passes its tool count and plugin through', async () => {
    // codex loads servers its switch cannot reach (a built-in, a plugin's):
    // the adapter says so per row, while every other row keeps its switch.
    const cwd = realDir();
    const { service } = harness(() =>
      Promise.resolve([
        { ...server('configured'), toolCount: 3, plugin: null },
        {
          ...server('codex_apps'),
          toolCount: 101,
          plugin: null,
          toggleUnavailableReason: 'built into codex',
          signInUnavailableReason: 'signs in with codex’s own account',
        },
        {
          ...server('from-plugin'),
          plugin: 'browser@openai-bundled',
          toggleUnavailableReason: 'comes with a plugin',
        },
      ]),
    );

    const listing = await service.list(AgentKind.Codex, cwd);

    expect(
      listing.servers.map((row) => [
        row.name,
        row.toggleUnavailableReason,
        row.signInUnavailableReason,
        row.toolCount,
        row.plugin,
      ]),
    ).toEqual([
      ['configured', null, null, 3, null],
      [
        'codex_apps',
        'built into codex',
        'signs in with codex’s own account',
        101,
        null,
      ],
      [
        'from-plugin',
        'comes with a plugin',
        null,
        undefined,
        'browser@openai-bundled',
      ],
    ]);
  });

  it('lets a CLI-wide refusal outrank a row’s own reason', async () => {
    const cwd = realDir();
    const { service } = harness(
      () =>
        Promise.resolve([
          { ...server('x'), toggleUnavailableReason: 'row reason' },
        ]),
      { toggleUnavailableReason: 'this CLI switches nothing' },
    );
    const listing = await service.list(AgentKind.CursorAgent, cwd);
    expect(listing.servers[0]?.toggleUnavailableReason).toBe(
      'this CLI switches nothing',
    );
  });

  it('retires that folder’s agent sessions, so the next turn re-reads MCP', async () => {
    // THE REPORTED DEFECT: a CLI reads its MCP configuration at spawn and
    // geniro keeps the process across a chat's turns, so a switch flipped here
    // reached the config and never reached the running agent — the agent's own
    // words in the transcript were "the connector may need the session
    // restarted". Marked, never closed: see `AgentSessionRegistry.markStale`.
    const cwd = realDir();
    const { service, sessions } = harness(() => Promise.resolve([server('a')]));
    const marked = vi.spyOn(sessions, 'markStaleWhere');

    await service.setEnabled(AgentKind.Claude, cwd, 'a', false);

    expect(marked).toHaveBeenCalledWith(
      AgentKind.Claude,
      expect.any(Function),
      expect.stringContaining('MCP'),
      'mcp',
    );
  });

  it('does NOT retire them when the toggle was refused', async () => {
    // A write that never landed changed nothing, and respawning a working
    // chat's CLI over it costs the user their warm process for no gain.
    const cwd = realDir();
    const { service, sessions } = harness(
      () => Promise.resolve([server('a')]),
      {
        facts: { lockedOff: ['a'] },
      },
    );
    const marked = vi.spyOn(sessions, 'markStaleWhere');

    await expect(
      service.setEnabled(AgentKind.Claude, cwd, 'a', true),
    ).rejects.toThrow();

    expect(marked).not.toHaveBeenCalled();
  });

  it('rejects a cwd that is not an absolute existing directory', async () => {
    const { service } = harness(() => Promise.resolve([]));

    await expect(
      service.list(AgentKind.Claude, 'relative/path'),
    ).rejects.toThrow(/absolute/);
    // The name says "existing directory" too, so assert that arm rather than
    // leaving it to the reader to assume `resolveValidCwd` covers it.
    await expect(
      service.list(AgentKind.Claude, '/definitely/not/here/at/all'),
    ).rejects.toThrow(/does not exist/);
  });

  it('validates the cwd even for an agent that cannot be listed', async () => {
    // Ordering, not just validation: with `resolveValidCwd` below the refusal,
    // a bad cwd is a 400 for claude and a 200 for cursor — and the day cursor
    // gains a listing, folders that used to succeed start failing.
    const registry = {
      for: () =>
        ({
          listMcpServers: vi.fn(),
          getConfig: () => ({
            mcp: { listingUnavailableReason: 'no listing on this CLI yet' },
          }),
        }) as unknown as AgentAdapter,
    } as unknown as AgentAdapterRegistry;
    const service = new AgentMcpService(
      registry,
      new ProcessRegistry(),
      new AgentVersionService(),
      emptyHarvest(),
      new AgentSessionRegistry(),
      { resolveVersionFn: () => Promise.resolve('1') },
    );

    await expect(
      service.list(AgentKind.CursorAgent, 'relative/path'),
    ).rejects.toThrow(/absolute/);
  });

  it('registers the listing child so shutdown can reap its process group', async () => {
    // The listing forks the user's MCP servers; an unregistered child orphans
    // them on shutdown.
    const cwd = realDir();
    const processes = new ProcessRegistry();
    const registerSpy = vi.spyOn(processes, 'register');
    const adapter = {
      getConfig: () => ({
        mcp: {
          listingUnavailableReason: null,
          toggleUnavailableReason: null,
          notInToggleableScopeReason: 'not a project server',
          userDisabledReason: 'you switched it off yourself',
          changeReach: {
            toggle: { where: 'folder', perProfile: true },
            signIn: { where: 'folder', perProfile: true },
          },
        },
      }),
      listMcpServers: (
        _input: { cwd: string },
        options: {
          onSpawn?: (
            child: unknown,
            spawnInfo: { processGroup: boolean },
          ) => void;
        },
      ) => {
        options.onSpawn?.(
          { pid: 7, kill: () => true, once: () => undefined },
          { processGroup: true },
        );
        return Promise.resolve({ ok: true as const, servers: [server('a')] });
      },
      // The real shape. It carried `{projectServers, userDisabled}` — fields
      // `AgentMcpFolderFacts` has not had for two milestones — and stayed green
      // because nothing this test asserts on ever read them.
      readMcpServerSources: () =>
        Promise.resolve({ sources: [], unreadable: [] }),
      readMcpFolderFacts: () =>
        Promise.resolve({
          disabled: [],
          lockedOff: [],
          origins: {},
          interactiveOnlyNote: null,
          plugins: [],
        }),
    } as unknown as AgentAdapter;
    const service = new AgentMcpService(
      { for: () => adapter } as unknown as AgentAdapterRegistry,
      processes,
      new AgentVersionService(),
      emptyHarvest(),
      new AgentSessionRegistry(),
      { resolveVersionFn: () => Promise.resolve('1') },
    );

    await service.list(AgentKind.Claude, cwd);

    const listing = registerSpy.mock.calls.find(([id]) =>
      String(id).startsWith('mcp:list:'),
    );
    expect(listing).toBeDefined();

    // Registering is not enough — the handle must reap the GROUP. The listing
    // health-checks, so the user's own MCP servers run one generation below
    // it, and a single-PID cancel leaves them running. Asserting only the id
    // keeps passing with the group wiring deleted, which is the pin that
    // actually matters here.
    const kill = vi.spyOn(process, 'kill').mockImplementation((): true => true);
    try {
      (listing?.[1] as { cancel: () => void }).cancel();
      expect(kill).toHaveBeenCalledWith(-7, 'SIGKILL');
    } finally {
      kill.mockRestore();
    }
  });
});

describe('AgentMcpService.listedTargetsOf', () => {
  const remote = (name: string, target: string | null): AgentMcpServer => ({
    ...server(name),
    target,
    transport: 'http',
  });
  const connectorsOnly = (accountConnectors: string[]) => ({
    accountConnectors,
    inFolder: [],
  });

  it('names the target and transport the listing gives each asked server, and leaves out one it gives none', async () => {
    const { service } = harness(() =>
      Promise.resolve([
        server('codegraph'),
        remote('claude.ai Slack', 'https://mcp.slack.com/mcp'),
        remote('claude.ai Blank', ''),
        remote('claude.ai Unnamed', null),
      ]),
    );

    const targets = await service.listedTargetsOf(
      AgentKind.Claude,
      realDir(),
      null,
      connectorsOnly([
        'claude.ai Slack',
        'claude.ai Blank',
        'claude.ai Unnamed',
      ]),
    );

    expect([...targets]).toEqual([
      [
        'claude.ai Slack',
        { target: 'https://mcp.slack.com/mcp', transport: 'http' },
      ],
    ]);
  });

  it('lists the folder rather than answering from a turn’s harvest, which names no target', async () => {
    const cwd = realDir();
    const harvest = emptyHarvest();
    harvest.record('claude', cwd, null, [server('claude.ai Booking.com')]);
    const { service, listMcpServers } = harness(
      () =>
        Promise.resolve([
          remote(
            'claude.ai Booking.com',
            'https://demandapi-mcp.booking.com/*',
          ),
        ]),
      { harvest },
    );

    const targets = await service.listedTargetsOf(
      AgentKind.Claude,
      cwd,
      null,
      connectorsOnly(['claude.ai Booking.com']),
    );

    expect(targets.get('claude.ai Booking.com')?.target).toBe(
      'https://demandapi-mcp.booking.com/*',
    );
    expect(listMcpServers).toHaveBeenCalledTimes(1);
  });

  it('takes a connector’s target from another folder’s listing under the profile without listing again', async () => {
    const { service, listMcpServers } = harness(() =>
      Promise.resolve([remote('claude.ai Slack', 'https://mcp.slack.com/mcp')]),
    );
    await service.list(AgentKind.Claude, realDir());
    expect(listMcpServers).toHaveBeenCalledTimes(1);

    const targets = await service.listedTargetsOf(
      AgentKind.Claude,
      realDir(),
      null,
      connectorsOnly(['claude.ai Slack']),
    );

    expect(targets.get('claude.ai Slack')?.target).toBe(
      'https://mcp.slack.com/mcp',
    );
    expect(listMcpServers).toHaveBeenCalledTimes(1);
  });

  it('reads a folder’s own server from that folder’s listing, never another folder’s', async () => {
    const other = realDir();
    const cwd = realDir();
    const { service, listMcpServers } = harness((input) =>
      Promise.resolve([
        remote('claude.ai Slack', 'https://mcp.slack.com/mcp'),
        remote(
          'linear',
          input.cwd === other
            ? 'https://other/mcp'
            : 'https://mcp.linear.app/mcp',
        ),
      ]),
    );
    await service.list(AgentKind.Claude, other);

    const targets = await service.listedTargetsOf(AgentKind.Claude, cwd, null, {
      accountConnectors: ['claude.ai Slack'],
      inFolder: ['linear'],
    });

    expect(targets.get('linear')).toEqual({
      target: 'https://mcp.linear.app/mcp',
      transport: 'http',
    });
    expect(listMcpServers).toHaveBeenCalledTimes(2);
  });

  it('answers no targets when the listing fails', async () => {
    const { service } = harness(() => Promise.reject(new Error('timed out')));

    const targets = await service.listedTargetsOf(
      AgentKind.Claude,
      realDir(),
      null,
      { accountConnectors: ['claude.ai Slack'], inFolder: ['linear'] },
    );

    expect(targets.size).toBe(0);
  });
});

describe('AgentMcpService scope + disabled overlay', () => {
  const nothingOff: Partial<AgentMcpFolderFacts> = {
    disabled: [],
    lockedOff: [],
  };

  it('lets a server be switched, whatever scope defined it', async () => {
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([server('global')]), {
      facts: nothingOff,
    });

    const [row] = (await service.list(AgentKind.Claude, cwd)).servers;

    expect(row?.toggleUnavailableReason).toBeNull();
    expect(row?.disabled).toBe(false);
  });

  it('gives no switch to a server the user turned down themselves', async () => {
    // The CLI UNIONs the rejection lists, so geniro can never pull a name back
    // out of the user's own. Offering the switch would be a control that
    // silently does nothing in the one direction the user would try.
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([server('proj')]), {
      facts: { disabled: [], lockedOff: ['proj'] },
    });

    const [row] = (await service.list(AgentKind.Claude, cwd)).servers;

    expect(row?.disabled).toBe(true);
    expect(row?.toggleUnavailableReason).not.toBeNull();
  });

  it('reports a server the config has switched off as disabled', async () => {
    // The LISTING cannot see it — `claude mcp list` reports a disabled server
    // as though it were live (probe-verified) — so the row's state comes from
    // the config's own list, not from the health reading.
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([server('proj')]), {
      facts: { disabled: ['proj'], lockedOff: [] },
    });

    const [row] = (await service.list(AgentKind.Claude, cwd)).servers;

    expect(row?.disabled).toBe(true);
    // Still switchable — it was switched off through this same list.
    expect(row?.toggleUnavailableReason).toBeNull();
  });

  it('applies the overlay to a CACHED listing, not just a fresh one', async () => {
    // The disabled set changes independently of the health reading. Decorating
    // only the fresh path would leave a toggled row reading its old state for
    // the rest of the listing's five-minute TTL — the switch would appear to
    // snap back.
    const cwd = realDir();
    const { service, listMcpServers } = harness(
      () => Promise.resolve([server('proj')]),
      { facts: nothingOff },
    );
    await service.list(AgentKind.Claude, cwd);
    await service.setEnabled(AgentKind.Claude, cwd, 'proj', false);

    const [row] = (await service.list(AgentKind.Claude, cwd)).servers;

    expect(listMcpServers).toHaveBeenCalledTimes(1);
    expect(row?.disabled).toBe(true);
  });

  it('renders every row read-only when the folder facts cannot be read', async () => {
    // Knowing nothing must not be rendered as "everything is toggleable".
    const cwd = realDir();
    // Facts that WOULD make the row toggleable, so the assertions below hold
    // only if the catch is what produced them.
    const { service } = harness(() => Promise.resolve([server('proj')]), {
      facts: nothingOff,
    });
    const adapter = (
      service as unknown as {
        adapters: { for: () => { readMcpFolderFacts: () => Promise<never> } };
      }
    ).adapters.for();
    adapter.readMcpFolderFacts = () => Promise.reject(new Error('EACCES'));

    const [row] = (await service.list(AgentKind.Claude, cwd)).servers;

    expect(row?.scope).toBe('unknown');
    expect(row?.toggleUnavailableReason).not.toBeNull();
  });
});

describe('AgentMcpService.setEnabled', () => {
  const nothingOff: Partial<AgentMcpFolderFacts> = {
    disabled: [],
    lockedOff: [],
  };

  it('switches a server off and reports it back as disabled', async () => {
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([server('proj')]), {
      facts: nothingOff,
    });

    const listing = await service.setEnabled(
      AgentKind.Claude,
      cwd,
      'proj',
      false,
    );

    expect(listing.servers[0]?.disabled).toBe(true);
  });

  it('reads and writes the PROFILE the caller named, not the CLI’s default', async () => {
    // BOTH halves of one write, which is why both are asserted: the
    // locked-off check and the write itself have to describe the profile the
    // panel listed. This route hardcoded `null` on the read and passed no
    // profile at all to the write, so under a config directory it consulted
    // one account's config and edited that account's file while the rows on
    // screen came from another — the toggle moved and changed nothing.
    const cwd = realDir();
    const profile = realDir();
    const { service, readMcpFolderFacts, setMcpServerEnabled } = harness(
      () => Promise.resolve([server('proj')]),
      { facts: nothingOff },
    );

    await service.setEnabled(AgentKind.Claude, cwd, 'proj', false, {
      configDir: profile,
    });

    expect(readMcpFolderFacts).toHaveBeenCalledWith(cwd, profile);
    expect(setMcpServerEnabled).toHaveBeenCalledWith(
      cwd,
      'proj',
      false,
      expect.objectContaining({ configDir: profile }),
    );
  });

  it('reports the switch that landed even when the rows come from a harvest', async () => {
    // Every other case here runs on an EMPTY harvest, so they all take the
    // ask-the-adapter path. With one present the short-circuit sits above that
    // ask, and the rows it returns were captured BEFORE the write — a turn
    // reported the server `connected`, and nothing re-dials it here. What
    // corrects them is the folder-facts overlay, which is read fresh on every
    // exit path; without that, a toggle would answer with its own stale
    // "connected, enabled" row and the switch would snap back.
    const cwd = realDir();
    const harvest = emptyHarvest();
    harvest.record('claude', cwd, null, [server('proj')]);
    const { service, listMcpServers } = harness(
      () => Promise.resolve([server('proj')]),
      { facts: nothingOff, harvest },
    );

    const listing = await service.setEnabled(
      AgentKind.Claude,
      cwd,
      'proj',
      false,
    );

    expect(listMcpServers).not.toHaveBeenCalled();
    expect(listing.servers[0]?.disabled).toBe(true);
    expect(listing.pending).toBe(false);
  });

  it('re-reads the folder AFTER the write, so the row is the state that landed', async () => {
    // The write changes exactly the half the facts report, so answering from
    // the pre-write copy would render the state the user just left — a switch
    // that visibly snaps back.
    const cwd = realDir();
    const { service, readMcpFolderFacts } = harness(
      () => Promise.resolve([server('proj')]),
      { facts: nothingOff },
    );

    const listing = await service.setEnabled(
      AgentKind.Claude,
      cwd,
      'proj',
      false,
    );

    expect(readMcpFolderFacts.mock.calls.length).toBeGreaterThan(1);
    expect(listing.servers[0]).toMatchObject({
      name: 'proj',
      disabled: true,
      toggleUnavailableReason: null,
    });
  });

  it('switches it back on', async () => {
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([server('proj')]), {
      facts: nothingOff,
    });
    await service.setEnabled(AgentKind.Claude, cwd, 'proj', false);

    const listing = await service.setEnabled(
      AgentKind.Claude,
      cwd,
      'proj',
      true,
    );

    expect(listing.servers[0]?.disabled).toBe(false);
  });

  it('reports a failed write as a refusal instead of a silent success', async () => {
    // The adapter reaches the user's own config and a real lock. A write that
    // could not be taken must not come back as a listing claiming it landed.
    const cwd = realDir();
    const { service, setMcpServerEnabled } = harness(
      () => Promise.resolve([server('proj')]),
      { facts: nothingOff },
    );
    setMcpServerEnabled.mockRejectedValueOnce(new Error('ELOCKED'));

    await expect(
      service.setEnabled(AgentKind.Claude, cwd, 'proj', false),
    ).rejects.toThrow(/ELOCKED/);
  });

  it('refuses to re-enable one the user turned down themselves', async () => {
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([server('proj')]), {
      facts: { disabled: [], lockedOff: ['proj'] },
    });

    await expect(
      service.setEnabled(AgentKind.Claude, cwd, 'proj', true),
    ).rejects.toThrow();
  });

  it('refuses for a CLI that cannot be told which servers to load', async () => {
    const cwd = realDir();
    const registry = {
      for: () =>
        ({
          getConfig: () => ({
            mcp: { listingUnavailableReason: 'no listing on this CLI yet' },
          }),
          readMcpServerSources: () =>
            Promise.resolve({ sources: [], unreadable: [] }),
          readMcpFolderFacts: () =>
            Promise.resolve({
              disabled: [],
              lockedOff: [],
              origins: {},
              interactiveOnlyNote: null,
              plugins: [],
            }),
        }) as unknown as AgentAdapter,
    } as unknown as AgentAdapterRegistry;
    const service = new AgentMcpService(
      registry,
      new ProcessRegistry(),
      new AgentVersionService(),
      emptyHarvest(),
      new AgentSessionRegistry(),
      { resolveVersionFn: () => Promise.resolve('1') },
    );

    await expect(
      service.setEnabled(AgentKind.CursorAgent, cwd, 'anything', false),
    ).rejects.toThrow();
  });

  it('does not reach the adapter when it refuses', async () => {
    const cwd = realDir();
    const { service, setMcpServerEnabled } = harness(
      () => Promise.resolve([server('proj')]),
      { facts: { disabled: [], lockedOff: ['proj'] } },
    );

    await service
      .setEnabled(AgentKind.Claude, cwd, 'proj', true)
      .catch(() => undefined);

    expect(setMcpServerEnabled).not.toHaveBeenCalled();
  });

  it('hands the adapter the folder, so one folder’s switch is only its own', async () => {
    const dirA = realDir();
    const { service, setMcpServerEnabled } = harness(
      () => Promise.resolve([server('proj')]),
      { facts: nothingOff },
    );

    await service.setEnabled(AgentKind.Claude, dirA, 'proj', false);

    expect(setMcpServerEnabled).toHaveBeenCalledWith(
      dirA,
      'proj',
      false,
      // The options bag exists for an adapter whose mechanism is a SUBCOMMAND
      // rather than a file: without `onSpawn` that child is never registered,
      // and shutdown cannot reap it. Asserted here rather than in its own case
      // because this is the one call site that has to carry it.
      expect.objectContaining({ onSpawn: expect.any(Function) }),
    );
  });

  describe('a CLI whose disabled state is only visible in the listing', () => {
    // cursor's case. Its `mcp disable` writes state geniro deliberately does not
    // go looking for on disk (the path needs the git root and the right one of
    // the CLI's two project-dir functions), so `readMcpFolderFacts` reports
    // nothing and the ONLY evidence a server is off is the next `mcp list`
    // saying `disabled`. The cached reading was taken BEFORE the write, which is
    // what these two pin.

    it('does not spring the switch back in the answer to the write itself', async () => {
      const cwd = realDir();
      const { service } = harness(() => Promise.resolve([server('a')]), {
        recordsFacts: false,
      });
      // Populates the cache with the pre-write reading — `connected`.
      await service.list(AgentKind.CursorAgent, cwd);

      const after = await service.setEnabled(
        AgentKind.CursorAgent,
        cwd,
        'a',
        false,
      );

      // Without the patch this is `false`: facts know nothing and the cached row
      // still says `connected`, so the route answers that the server the user
      // just switched off is on.
      expect(after.servers[0]?.disabled).toBe(true);
    });

    it('asks the CLI about that ONE server when switching it on, and uses the answer', async () => {
      // The whole reason `readMcpServerHealth` exists. `unknown` was honest but
      // useless — a row with no health and no Sign in control — and re-dialling
      // the FOLDER to fix it would launch every server in it. One server's dial
      // costs 1.2–3.7s against 4–9s (cursor, measured), so the answer is asked
      // for rather than assumed.
      const cwd = realDir();
      const { service, readMcpServerHealth } = harness(
        () => Promise.resolve([server('a')]),
        {
          recordsFacts: false,
          probeHealth: { status: 'needs_auth', detail: null },
        },
      );
      await service.list(AgentKind.CursorAgent, cwd);
      await service.setEnabled(AgentKind.CursorAgent, cwd, 'a', false);

      const back = await service.setEnabled(
        AgentKind.CursorAgent,
        cwd,
        'a',
        true,
      );

      // `needs_auth` and not `unknown`: this is the status the panel draws a
      // Sign in button for, and it is the majority state of a real listing.
      expect(back.servers[0]?.status).toBe('needs_auth');
      expect(back.servers[0]?.disabled).toBe(false);
      // `configDir` rides the dial for the same reason it rides the write: the
      // ON direction re-reads a server's health, and reading it under a
      // different profile than the one just written would report about servers
      // this toggle never touched. Null here is the default profile, which is
      // what this case runs under.
      expect(readMcpServerHealth).toHaveBeenCalledWith(
        { cwd, server: 'a', configDir: null },
        expect.objectContaining({ onSpawn: expect.any(Function) }),
      );
    });

    // claude keys its switch by the REPOSITORY, so a worktree, the main
    // checkout and every subfolder share one — and a reading another folder
    // cached as `disabled` went on showing the server off after it was switched
    // back on from here, for the rest of the TTL.
    it('drops ANOTHER folder’s reading that still says the server is off when switching it on', async () => {
      const here = realDir();
      const sibling = realDir();
      const { service, listMcpServers } = harness(
        () => Promise.resolve([server('a')]),
        { recordsFacts: false },
      );
      await service.list(AgentKind.CursorAgent, sibling);
      await service.setEnabled(AgentKind.CursorAgent, sibling, 'a', false);
      await service.list(AgentKind.CursorAgent, here);
      const dials = listMcpServers.mock.calls.length;

      await service.setEnabled(AgentKind.CursorAgent, here, 'a', true);
      const reopened = await service.list(AgentKind.CursorAgent, sibling);

      // Asked again rather than served the stale `disabled` — only the CLI
      // knows whether that folder shares the switch.
      expect(listMcpServers.mock.calls.length).toBeGreaterThan(dials);
      expect(reopened.servers[0]?.disabled).toBe(false);
    });

    it('does NOT dial when switching a server off', async () => {
      // Nothing to verify: the CLI reports a switched-off server as `disabled`,
      // and dialling a server in order to stop using it would launch the very
      // process the user just asked not to run.
      const cwd = realDir();
      const { service, readMcpServerHealth } = harness(
        () => Promise.resolve([server('a')]),
        {
          recordsFacts: false,
          probeHealth: { status: 'connected', detail: null },
        },
      );
      // Populates the cache, so the row below is the PATCHED one rather than a
      // fresh dial's — otherwise this would assert nothing about the patch.
      await service.list(AgentKind.CursorAgent, cwd);

      const off = await service.setEnabled(
        AgentKind.CursorAgent,
        cwd,
        'a',
        false,
      );

      expect(readMcpServerHealth).not.toHaveBeenCalled();
      expect(off.servers[0]?.status).toBe('disabled');
    });

    for (const throws of ['sync', 'async'] as const) {
      it(`still reports the toggle that LANDED when the probe throws (${throws})`, async () => {
        // The probe runs after a write that already took effect. Letting its
        // failure reach the caller would report a switch that moved as one that
        // did not — and the user would flip it back, undoing a change that had
        // worked. The sync case needs its own run because a bare call would
        // bypass the `.catch` entirely.
        const cwd = realDir();
        const { service } = harness(() => Promise.resolve([server('a')]), {
          recordsFacts: false,
          probeThrows: throws,
        });
        await service.list(AgentKind.CursorAgent, cwd);
        await service.setEnabled(AgentKind.CursorAgent, cwd, 'a', false);

        const back = await service.setEnabled(
          AgentKind.CursorAgent,
          cwd,
          'a',
          true,
        );

        expect(back.servers[0]?.disabled).toBe(false);
        // Degraded to the honest placeholder, not to a guess.
        expect(back.servers[0]?.status).toBe('unknown');
      });
    }

    it('states an ON server’s health as unknown rather than inventing one', async () => {
      // Asymmetric on purpose. Switching a server OFF makes the CLI report
      // exactly `disabled`; switching one ON leaves its health whatever a dial
      // would find, and nothing has dialled it. `connected` here would be the
      // panel asserting a server works because a switch moved.
      const cwd = realDir();
      const { service } = harness(() => Promise.resolve([server('a')]), {
        recordsFacts: false,
      });
      await service.list(AgentKind.CursorAgent, cwd);
      await service.setEnabled(AgentKind.CursorAgent, cwd, 'a', false);

      const back = await service.setEnabled(
        AgentKind.CursorAgent,
        cwd,
        'a',
        true,
      );

      expect(back.servers[0]?.disabled).toBe(false);
      expect(back.servers[0]?.status).toBe('unknown');
      // The reason belonged to the status it explained.
      expect(back.servers[0]?.detail).toBeNull();
    });
  });

  it('registers the child of a toggle that reaches the CLI, so shutdown can reap it', async () => {
    // The `onSpawn` above is only half the obligation — a hand-off nothing acts
    // on is the same as none. This drives the real seam: the adapter calls
    // `onSpawn` the way `CursorAcpAdapter.setMcpServerEnabled` does through
    // `runCommand`, and the registry must then hold a handle.
    const cwd = realDir();
    const processes = new ProcessRegistry();
    const child = new EventEmitter() as unknown as ChildProcess;
    const setMcpServerEnabled = vi.fn(
      (
        _cwd: string,
        _server: string,
        _enabled: boolean,
        options: {
          onSpawn?: (c: ChildProcess, i: AgentSpawnInfo) => void;
        } = {},
      ) => {
        options.onSpawn?.(child, { processGroup: false });
        return Promise.resolve();
      },
    );
    const adapter = {
      listMcpServers: () =>
        Promise.resolve({ ok: true as const, servers: [server('a')] }),
      getConfig: () => ({
        mcp: {
          listingUnavailableReason: null,
          toggleUnavailableReason: null,
          userDisabledReason: 'you switched it off yourself',
          changeReach: {
            toggle: { where: 'folder', perProfile: true },
            signIn: { where: 'folder', perProfile: true },
          },
        },
      }),
      readMcpServerSources: () =>
        Promise.resolve({ sources: [], unreadable: [] }),
      readMcpFolderFacts: () =>
        Promise.resolve({
          disabled: [],
          lockedOff: [],
          origins: {},
          interactiveOnlyNote: null,
          plugins: [],
        }),
      setMcpServerEnabled,
    } as unknown as AgentAdapter;
    const service = new AgentMcpService(
      { for: () => adapter } as unknown as AgentAdapterRegistry,
      processes,
      new AgentVersionService(),
      emptyHarvest(),
      new AgentSessionRegistry(),
      {
        resolveVersionFn: () => Promise.resolve('1.0.0'),
        folderlessDir: join(realDir(), 'folderless'),
      },
    );

    const registered = vi.spyOn(processes, 'register');

    await service.setEnabled(AgentKind.CursorAgent, cwd, 'a', false);

    // The id captured from the real call, then read back off the registry: the
    // spy alone would pass on a `register` that threw the handle away, and
    // `activeCount` alone could not tell this child from another spec's.
    expect(registered).toHaveBeenCalledTimes(1);
    const id = registered.mock.calls[0]?.[0] ?? '';
    expect(id).toMatch(/^mcp:toggle:/);
    expect(processes.has(id)).toBe(true);
  });
});

describe('the turn harvest', () => {
  /** A harvest store already holding what a turn reported for `cwd`. */
  function harvestOf(cwd: string, servers: AgentMcpServer[]): McpHarvestStore {
    const store = new McpHarvestStore({
      file: join(realDir(), 'mcp-harvest.json'),
    });
    store.record(AgentKind.Claude, cwd, null, servers);
    return store;
  }

  const harvested = (
    name: string,
    status: AgentMcpServer['status'] = 'connected',
  ): AgentMcpServer => ({
    name,
    target: null,
    transport: null,
    status,
    detail: null,
  });

  it('answers from a turn’s report WITHOUT dialling the servers', async () => {
    // THE point of the feature. Asking the adapter means `claude mcp list`,
    // which health-checks by starting every configured server — 6.7s measured,
    // and bounded by the slowest one. A turn already said this, for free.
    const cwd = realDir();
    const { service, listMcpServers } = harness(
      () => Promise.reject(new Error('the CLI must not be asked')),
      { harvest: harvestOf(cwd, [harvested('codegraph')]) },
    );

    const listing = await service.list(AgentKind.Claude, cwd);

    expect(listMcpServers).not.toHaveBeenCalled();
    expect(listing.servers.map((s) => s.name)).toEqual(['codegraph']);
  });

  it('asks the CLI when its own listing is wanted, for the address no turn names', async () => {
    const cwd = realDir();
    const { service } = harness(
      () =>
        Promise.resolve([{ ...server('mail'), target: 'https://mail/mcp' }]),
      { harvest: harvestOf(cwd, [harvested('mail')]) },
    );

    const listing = await service.list(AgentKind.Claude, cwd, {
      listingOnly: true,
    });

    expect(listing.servers).toMatchObject([
      { name: 'mail', target: 'https://mail/mcp' },
    ]);
  });

  it('still dials when the user asks for a refresh', async () => {
    // Reconnect is the ONE way a settled status is re-read: init reports the
    // state at turn start and nothing later updates it, so a `failed` server
    // stays failed in the harvest forever. Serving the harvest here would
    // make the button inert.
    const cwd = realDir();
    const { service, listMcpServers } = harness(
      () => Promise.resolve([server('dialled')]),
      { harvest: harvestOf(cwd, [harvested('codegraph', 'failed')]) },
    );

    const listing = await service.list(AgentKind.Claude, cwd, {
      refresh: true,
    });

    expect(listMcpServers).toHaveBeenCalledTimes(1);
    expect(listing.servers.map((s) => s.name)).toEqual(['dialled']);
  });

  it('dials instead of answering when the turn saw a server still connecting', async () => {
    const cwd = realDir();
    const { service, listMcpServers } = harness(
      () =>
        Promise.resolve([
          server('codegraph'),
          server('datadog-mcp'),
          { ...server('project-only'), status: 'pending' as const },
        ]),
      {
        harvest: harvestOf(cwd, [
          harvested('codegraph'),
          harvested('datadog-mcp', 'loading'),
          harvested('project-only', 'loading'),
        ]),
      },
    );

    const listing = await service.list(AgentKind.Claude, cwd);

    expect(listMcpServers).toHaveBeenCalledTimes(1);
    expect(
      Object.fromEntries(listing.servers.map((s) => [s.name, s.status])),
    ).toEqual({
      codegraph: 'connected',
      'datadog-mcp': 'connected',
      'project-only': 'pending',
    });
  });

  it('prefers a FRESH dialled reading over the harvest', async () => {
    // The harvest is the floor, never the ceiling: a verified reading carries
    // each server's command line and a settled status, so it wins while it is
    // still fresh.
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([server('dialled')]), {
      harvest: harvestOf(cwd, [harvested('codegraph')]),
    });

    await service.list(AgentKind.Claude, cwd, { refresh: true });
    const listing = await service.list(AgentKind.Claude, cwd);

    expect(listing.servers.map((s) => s.name)).toEqual(['dialled']);
  });

  it('fills a harvested row’s command line from a LAPSED reading', async () => {
    // Neither source is a superset: the harvest has the fresher status, the
    // old listing has the `target` init never reports — and `target` is what
    // the panel's row tooltip shows.
    const cwd = realDir();
    const { service, setNow } = harness(
      () => Promise.resolve([server('codegraph')]),
      { harvest: harvestOf(cwd, [harvested('codegraph', 'failed')]) },
    );

    await service.list(AgentKind.Claude, cwd, { refresh: true });
    setNow(1_000 + 10 * 60_000);
    const [row] = (await service.list(AgentKind.Claude, cwd)).servers;

    expect(row).toMatchObject({
      name: 'codegraph',
      target: 'node codegraph.js',
      transport: 'stdio',
      // The harvest's own, not the lapsed reading's `connected`.
      status: 'failed',
    });
  });

  it('does not resurrect a server the turn no longer loads', async () => {
    // A server missing from the turn's report is genuinely gone — switched off
    // or removed. Merging the old listing in as a union would put it back on
    // screen, with a switch, after the user turned it off.
    const cwd = realDir();
    const { service, setNow } = harness(
      () => Promise.resolve([server('kept'), server('removed')]),
      { harvest: harvestOf(cwd, [harvested('kept')]) },
    );

    await service.list(AgentKind.Claude, cwd, { refresh: true });
    setNow(1_000 + 10 * 60_000);
    const listing = await service.list(AgentKind.Claude, cwd);

    expect(listing.servers.map((s) => s.name)).toEqual(['kept']);
  });

  it('drops a lapsed failure reason once the status has changed', async () => {
    // A `detail` explains a STATUS. Pinning yesterday's failure reason under
    // today's `connected` row would state a problem that no longer exists —
    // and the panel renders that string to the user verbatim.
    const cwd = realDir();
    const { service, setNow } = harness(
      () =>
        Promise.resolve([
          {
            ...server('flaky'),
            status: 'failed' as const,
            detail: 'ECONNREFUSED',
          },
        ]),
      { harvest: harvestOf(cwd, [harvested('flaky', 'connected')]) },
    );

    await service.list(AgentKind.Claude, cwd, { refresh: true });
    setNow(1_000 + 10 * 60_000);
    const [row] = (await service.list(AgentKind.Claude, cwd)).servers;

    expect(row).toMatchObject({ status: 'connected', detail: null });
    // ...but the command line, which does not depend on the status, survives.
    expect(row?.target).toBe('node flaky.js');
  });
});

/**
 * Who may hold a socket open across a cold dial, and who may not.
 *
 * The panel's read is answered inside the first-paint budget and the dial
 * finishes behind it, so it must inherit the ADAPTER's deadline — which is
 * sized for a genuinely cold dial of the user's own servers (claude: two
 * minutes). Capping it here is what produced "could not read MCP servers —
 * claude did not answer" on a listing that was merely slow.
 *
 * The toggle is the opposite: its whole answer IS the resulting listing, so it
 * awaits the dial inside the request and must give up before the renderer's own
 * 60s route timeout arrives in front of it.
 */
describe('cold-dial deadlines', () => {
  it('leaves the panel read on the adapter’s own deadline', async () => {
    const cwd = realDir();
    const { service, listMcpServers } = harness(() =>
      Promise.resolve([server('a')]),
    );

    await service.list(AgentKind.Claude, cwd);

    // Not "some other number" — ABSENT, so `listMcpServers` falls through to
    // its own `options.timeoutMs ?? CLAUDE_MCP_LIST_TIMEOUT_MS` default.
    const [, options] = listMcpServers.mock.calls[0] as [
      unknown,
      { timeoutMs?: number } | undefined,
    ];
    expect(options?.timeoutMs).toBeUndefined();
  });

  it('caps a toggle’s blocking read so the request cannot outlive the client', async () => {
    const cwd = realDir();
    const { service, listMcpServers } = harness(() =>
      Promise.resolve([server('a')]),
    );

    // No prior `list`, so the cache is cold and the toggle's own read really
    // does dial — which is the only path this cap governs.
    await service.setEnabled(AgentKind.Claude, cwd, 'a', false);

    const [, options] = listMcpServers.mock.calls[0] as [
      unknown,
      { timeoutMs?: number } | undefined,
    ];
    expect(options?.timeoutMs).toBe(BLOCKING_LIST_TIMEOUT_MS);
  });
});

describe('AgentMcpService.recheckServer', () => {
  it('dials ONE server and leaves the rest of the folder alone', async () => {
    // The narrow counterpart to `refresh`. A refresh re-dials every server the
    // folder loads — ~1.1s each, so ~30s on a 47-server profile — which is the
    // wrong price for re-checking one row after a browser sign-in. REPORTED as
    // "I should not click reconnect… we dont need to update all list of mcps".
    const cwd = realDir();
    const { service, listMcpServers, readMcpServerHealth } = harness(() =>
      Promise.resolve([server('gmail'), server('slack')]),
    );
    await service.list(AgentKind.Claude, cwd);
    const listedBefore = listMcpServers.mock.calls.length;

    await service.recheckServer(AgentKind.Claude, cwd, 'gmail');

    expect(readMcpServerHealth).toHaveBeenCalled();
    // The folder was NOT re-dialled: the whole point of the route.
    expect(listMcpServers.mock.calls.length).toBe(listedBefore);
  });

  it('answers with the PROBE’s reading, not a stale one', async () => {
    // With a cold entry there is nothing for the cache patch to write onto, so
    // the read behind it falls through to the harvest paint and the freshly
    // dialled row comes back wearing the status the LAST TURN reported.
    // Measured exactly that way against a real profile: a re-check of a server
    // the CLI had just called `✔ Connected` answered `unknown`, which the
    // panel's post-sign-in re-check would read as still not authorized.
    const cwd = realDir();
    const harvest = emptyHarvest();
    harvest.record('claude', cwd, null, [
      { ...server('gmail'), status: 'unknown' },
    ]);
    const { service } = harness(() => new Promise<AgentMcpServer[]>(() => {}), {
      harvest,
      probeHealth: { status: 'connected', detail: null },
    });

    const listing = await service.recheckServer(AgentKind.Claude, cwd, 'gmail');

    expect(listing.servers.find((row) => row.name === 'gmail')?.status).toBe(
      'connected',
    );
  });

  it('patches only the PROFILE it dialled under, never another profile’s reading', async () => {
    // A profile is a separate account, and a server's health is an account
    // fact: signing in to gmail under one profile does not sign it in under
    // another. The harvest twin was already scoped per profile; the cache
    // patch was folder-wide, so a re-check under profile A repainted profile
    // B's cached row with A's answer for the rest of the TTL.
    const cwd = realDir();
    const profileA = realDir();
    const profileB = realDir();
    const { service, listMcpServers } = harness(
      () => Promise.resolve([server('gmail')]),
      { probeHealth: { status: 'needs_auth', detail: null } },
    );
    await service.list(AgentKind.Claude, cwd, { configDir: profileA });
    await service.list(AgentKind.Claude, cwd, { configDir: profileB });
    const listedBefore = listMcpServers.mock.calls.length;

    await service.recheckServer(AgentKind.Claude, cwd, 'gmail', {
      configDir: profileA,
    });
    const other = await service.list(AgentKind.Claude, cwd, {
      configDir: profileB,
    });
    const own = await service.list(AgentKind.Claude, cwd, {
      configDir: profileA,
    });

    // Both reads are cache hits — what they report is the patch, not a dial.
    expect(listMcpServers.mock.calls.length).toBe(listedBefore);
    expect(own.servers[0]?.status).toBe('needs_auth');
    expect(other.servers[0]?.status).toBe('connected');
  });
});

describe('AgentMcpService.copyPluginServer', () => {
  const input = (cwd: string) => ({
    agent: AgentKind.CursorAgent,
    cwd,
    plugin: 'datadog',
    server: 'datadog',
    variables: { DD_MCP_DOMAIN: 'mcp.datadoghq.com' },
  });

  it('re-dials every folder of that CLI and retires its kept sessions after a write', async () => {
    const cwd = realDir();
    const other = realDir();
    const { service, sessions, listMcpServers } = harness(() =>
      Promise.resolve([server('a')]),
    );
    await service.list(AgentKind.CursorAgent, other);
    await service.list(AgentKind.CursorAgent, other);
    expect(listMcpServers).toHaveBeenCalledTimes(1);
    const retired = vi.spyOn(sessions, 'markAgentStale');

    const listing = await service.copyPluginServer(input(cwd));

    expect(listing.pending).toBe(false);
    expect(retired).toHaveBeenCalledWith(
      AgentKind.CursorAgent,
      'its MCP servers changed',
      'mcp',
    );
    // A user-scope file changes every folder's answer: the other folder's
    // cached reading was dropped, so asking again dials again.
    await service.list(AgentKind.CursorAgent, other);
    expect(
      listMcpServers.mock.calls.filter(([arg]) => arg.cwd === other),
    ).toHaveLength(2);
  });

  it('leaves readings and sessions alone when the copy was already in place', async () => {
    const cwd = realDir();
    const { service, sessions, listMcpServers } = harness(
      () => Promise.resolve([server('a')]),
      { copyResult: { ok: true, name: 'datadog', changed: false } },
    );
    await service.list(AgentKind.CursorAgent, cwd);
    const retired = vi.spyOn(sessions, 'markAgentStale');

    await service.copyPluginServer(input(cwd));

    expect(retired).not.toHaveBeenCalled();
    expect(listMcpServers).toHaveBeenCalledTimes(1);
  });

  it('re-dials past a read that started before the write, and keeps that read out of the cache', async () => {
    // Add can be pressed while the panel's cold dial is still running. That
    // dial read the config before the copy, so joining it — or letting it land
    // in the cache afterwards — would hide the server just added.
    const cwd = realDir();
    let releaseOld: (servers: AgentMcpServer[]) => void = () => undefined;
    let calls = 0;
    const { service, listMcpServers } = harness(() => {
      calls += 1;
      return calls === 1
        ? new Promise<AgentMcpServer[]>((resolve) => {
            releaseOld = resolve;
          })
        : Promise.resolve([server('a'), server('datadog')]);
    });
    const first = await service.list(AgentKind.CursorAgent, cwd);
    expect(first.pending).toBe(true);

    const copied = await service.copyPluginServer(input(cwd));

    expect(listMcpServers).toHaveBeenCalledTimes(2);
    expect(copied.servers.map((row) => row.name)).toContain('datadog');
    releaseOld([server('a')]);
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    const after = await service.list(AgentKind.CursorAgent, cwd);
    expect(after.servers.map((row) => row.name)).toContain('datadog');
  });

  it('lets the old dial finish without dropping the new one it was replaced by', async () => {
    const cwd = realDir();
    const held: ((servers: AgentMcpServer[]) => void)[] = [];
    const { service, listMcpServers } = harness(
      () =>
        new Promise<AgentMcpServer[]>((resolve) => {
          held.push(resolve);
        }),
    );
    await service.list(AgentKind.CursorAgent, cwd);
    const copying = service.copyPluginServer(input(cwd));
    await vi.waitFor(() => expect(listMcpServers).toHaveBeenCalledTimes(2));

    held[0]?.([server('a')]);
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    const meanwhile = await service.list(AgentKind.CursorAgent, cwd);

    // Joined the copy's dial rather than starting a third.
    expect(meanwhile.pending).toBe(true);
    expect(listMcpServers).toHaveBeenCalledTimes(2);
    held[1]?.([server('a'), server('datadog')]);
    await copying;
  });

  it('does not hold a failure from before the copy for a later read', async () => {
    const cwd = realDir();
    let failOld: (err: Error) => void = () => undefined;
    let calls = 0;
    const { service, listMcpServers, setNow } = harness(() => {
      calls += 1;
      return calls === 1
        ? new Promise<AgentMcpServer[]>((_resolve, reject) => {
            failOld = reject;
          })
        : Promise.resolve([server('datadog')]);
    });
    await service.list(AgentKind.CursorAgent, cwd);
    await service.copyPluginServer(input(cwd));
    failOld(new Error('old dial broke'));
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    // Past the copy's own reading, so the next ask has to look further.
    setNow(10 * 60_000);

    const later = await service.list(AgentKind.CursorAgent, cwd);

    expect(later.unavailableReason).toBeNull();
    expect(listMcpServers).toHaveBeenCalledTimes(3);
  });

  it('forgets what a turn reported, which predates the copy', async () => {
    const cwd = realDir();
    const harvest = emptyHarvest();
    harvest.record(AgentKind.CursorAgent, cwd, null, [server('a')]);
    const { service } = harness(() => Promise.resolve([server('a')]), {
      harvest,
    });

    await service.copyPluginServer(input(cwd));

    expect(harvest.get(AgentKind.CursorAgent, cwd, null)).toBeNull();
  });

  it('answers a write that threw as the daemon’s own failure, with its reason', async () => {
    const { service } = harness(() => Promise.resolve([]), {
      copyThrows: new Error('EACCES: permission denied'),
    });

    await expect(
      service.copyPluginServer(input(realDir())),
    ).rejects.toMatchObject({
      statusCode: 500,
      message:
        'could not add datadog for cursor-agent: EACCES: permission denied',
    });
  });

  it('refuses with the adapter’s own reason, as a bad request', async () => {
    const { service } = harness(() => Promise.resolve([]), {
      copyResult: { ok: false, reason: 'DD_MCP_DOMAIN is required' },
    });

    await expect(
      service.copyPluginServer(input(realDir())),
    ).rejects.toMatchObject({
      statusCode: 400,
      message:
        'could not add datadog for cursor-agent: DD_MCP_DOMAIN is required',
    });
  });
});

describe('AgentMcpService — editing a profile’s MCP servers', () => {
  afterEach(() => clearSecrets());

  const SPEC = {
    name: 'acme',
    transport: 'stdio' as const,
    command: 'npx',
    args: [],
    env: { ACME_TOKEN: 'acme-secret-value-1234' },
    url: null,
    headers: {},
  };

  it('re-dials every folder of that CLI and retires its kept sessions after a save', async () => {
    const cwd = realDir();
    const { service, sessions, listMcpServers } = harness(() =>
      Promise.resolve([server('a')]),
    );
    await service.list(AgentKind.Claude, cwd);
    await service.list(AgentKind.Claude, cwd);
    expect(listMcpServers).toHaveBeenCalledTimes(1);
    const retired = vi.spyOn(sessions, 'markAgentStale');

    const doc = await service.writeConfig({
      agent: AgentKind.Claude,
      configDir: null,
      servers: { a: { command: 'x' } },
      version: 'sha256:v',
    });

    expect(doc.version).toBe('sha256:v');
    expect(retired).toHaveBeenCalledWith(
      AgentKind.Claude,
      'its MCP servers changed',
      'mcp',
    );
    await service.list(AgentKind.Claude, cwd);
    expect(listMcpServers).toHaveBeenCalledTimes(2);
  });

  it('leaves readings and sessions alone when the save changed nothing', async () => {
    const cwd = realDir();
    const { service, sessions, listMcpServers } = harness(
      () => Promise.resolve([server('a')]),
      { writeResult: { ok: true, changed: false } },
    );
    await service.list(AgentKind.Claude, cwd);
    const retired = vi.spyOn(sessions, 'markAgentStale');

    await service.writeConfig({
      agent: AgentKind.Claude,
      configDir: null,
      servers: {},
      version: 'sha256:v',
    });

    expect(retired).not.toHaveBeenCalled();
    await service.list(AgentKind.Claude, cwd);
    expect(listMcpServers).toHaveBeenCalledTimes(1);
  });

  it('refuses a map no CLI could start before the adapter is reached', async () => {
    const { service, writeMcpConfigDocument } = harness(() =>
      Promise.resolve([]),
    );
    await expect(
      service.writeConfig({
        agent: AgentKind.Claude,
        configDir: null,
        servers: { a: { args: ['x'] } },
        version: null,
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/needs a "command"/),
    });
    expect(writeMcpConfigDocument).not.toHaveBeenCalled();
  });

  it('answers the adapter’s refusal as a bad request and a throw as its own failure', async () => {
    const refused = harness(() => Promise.resolve([]), {
      writeResult: { ok: false, reason: 'the MCP servers changed since…' },
    });
    await expect(
      refused.service.writeConfig({
        agent: AgentKind.Codex,
        configDir: null,
        servers: {},
        version: 'v',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    const broken = harness(() => Promise.resolve([]), {
      writeThrows: new Error('EACCES'),
    });
    await expect(
      broken.service.addServer({
        agent: AgentKind.Codex,
        configDir: null,
        server: SPEC,
      }),
    ).rejects.toMatchObject({
      statusCode: 500,
      message: 'could not add acme for codex: EACCES',
    });
  });

  it('registers every env and header value for redaction before the CLI runs', async () => {
    let redactedDuringAdd = '';
    const { service, addMcpServer } = harness(() => Promise.resolve([]));
    addMcpServer.mockImplementation(() => {
      redactedDuringAdd = redactSecrets(
        'argv: ACME_TOKEN=acme-secret-value-1234',
      );
      return Promise.resolve({ ok: true, changed: true });
    });

    await service.addServer({
      agent: AgentKind.Claude,
      configDir: null,
      server: SPEC,
    });

    expect(redactedDuringAdd).not.toContain('acme-secret-value-1234');
    expect(addMcpServer).toHaveBeenCalledWith(
      { configDir: null, server: SPEC },
      expect.objectContaining({ cwd: expect.any(String) }),
    );
  });

  it('retires the CLI’s sessions after an add, and not after a refused one', async () => {
    const ok = harness(() => Promise.resolve([]));
    const retired = vi.spyOn(ok.sessions, 'markAgentStale');
    await ok.service.addServer({
      agent: AgentKind.Claude,
      configDir: null,
      server: SPEC,
    });
    expect(retired).toHaveBeenCalledTimes(1);

    const refused = harness(() => Promise.resolve([]), {
      writeResult: {
        ok: false,
        reason: 'a server named "acme" already exists',
      },
    });
    const notRetired = vi.spyOn(refused.sessions, 'markAgentStale');
    await expect(
      refused.service.addServer({
        agent: AgentKind.Claude,
        configDir: null,
        server: SPEC,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(notRetired).not.toHaveBeenCalled();
  });
});

describe('AgentMcpService — a re-check that finds a signed-in server connected', () => {
  it('clears the connected server’s entry from the profile’s needs-auth record and keeps the others', async () => {
    // claude skips dialling a claude.ai connector whose needs-auth entry is
    // younger than four hours, and a successful `claude mcp get` never clears
    // it — so only geniro, having seen the connect, can.
    const cwd = realDir();
    const profile = realDir();
    const cacheFile = join(profile, 'mcp-needs-auth-cache.json');
    writeFileSync(
      cacheFile,
      JSON.stringify({
        'claude.ai Figma': {
          timestamp: Date.now(),
          id: 'mcpsrv_01PhhzoKHQEGjSh3KyFsLWdE',
        },
        // A connector that really is signed out — nothing said it connected,
        // so its entry must survive.
        'claude.ai Linear': {
          timestamp: Date.now(),
          id: 'mcpsrv_01BPdmkzAzST7tqb596UuwTW',
        },
      }),
    );
    // What `claude mcp get "claude.ai Figma"` printed under that profile.
    const adapter = new ClaudeAdapter({
      groupSpawnFn: spawnAnswering(
        'claude.ai Figma:\n  Scope: claude.ai config\n  Status: ✔ Connected\n',
      ),
      homeDir: realDir(),
    });
    const service = new AgentMcpService(
      { for: () => adapter } as unknown as AgentAdapterRegistry,
      new ProcessRegistry(),
      new AgentVersionService(),
      emptyHarvest(),
      new AgentSessionRegistry(),
      {
        resolveVersionFn: () => Promise.resolve('2.1.295'),
        folderlessDir: join(realDir(), 'folderless'),
      },
    );

    await service.recheckServer(AgentKind.Claude, cwd, 'claude.ai Figma', {
      configDir: profile,
    });

    const cache = JSON.parse(readFileSync(cacheFile, 'utf8')) as Record<
      string,
      unknown
    >;
    expect(cache).not.toHaveProperty(['claude.ai Figma']);
    expect(cache).toHaveProperty(['claude.ai Linear']);
  });
});

describe('AgentMcpService — what seeing a server connect does to the CLI’s needs-auth record', () => {
  it('retires every kept session of that CLI when a record was cleared, since each started without the server', async () => {
    const cwd = realDir();
    const { service, sessions, forgetMcpNeedsAuth } = harness(
      () =>
        Promise.resolve([{ ...server('a'), status: 'needs_auth' as const }]),
      {
        probeHealth: { status: 'connected', detail: null },
        forgotNeedsAuth: true,
      },
    );
    const retired = vi.spyOn(sessions, 'markStaleWhere');

    await service.recheckServer(AgentKind.Claude, cwd, 'a');

    expect(forgetMcpNeedsAuth).toHaveBeenCalledTimes(1);
    expect(forgetMcpNeedsAuth).toHaveBeenCalledWith({
      servers: ['a'],
      configDir: null,
    });
    expect(retired).toHaveBeenCalledWith(
      AgentKind.Claude,
      expect.any(Function),
      'a is connected now',
      'mcp',
    );
  });

  it('retires nothing when the CLI held no record, so a routine re-check costs no respawn', async () => {
    const cwd = realDir();
    const { service, sessions, forgetMcpNeedsAuth } = harness(
      () =>
        Promise.resolve([{ ...server('a'), status: 'needs_auth' as const }]),
      { probeHealth: { status: 'connected', detail: null } },
    );
    const retired = vi.spyOn(sessions, 'markStaleWhere');

    await service.recheckServer(AgentKind.Claude, cwd, 'a');

    expect(forgetMcpNeedsAuth).toHaveBeenCalledTimes(1);
    expect(forgetMcpNeedsAuth).toHaveBeenCalledWith({
      servers: ['a'],
      configDir: null,
    });
    expect(retired).not.toHaveBeenCalled();
  });

  it('leaves the record alone when the re-check did not see the server connected', async () => {
    const cwd = realDir();
    const { service, forgetMcpNeedsAuth } = harness(
      () =>
        Promise.resolve([{ ...server('a'), status: 'needs_auth' as const }]),
      {
        probeHealth: { status: 'needs_auth', detail: null },
        forgotNeedsAuth: true,
      },
    );

    await service.recheckServer(AgentKind.Claude, cwd, 'a');

    expect(forgetMcpNeedsAuth).not.toHaveBeenCalled();
  });

  it('clears the records of the servers a fresh listing reads as connected, and only those', async () => {
    const cwd = realDir();
    const { service, sessions, forgetMcpNeedsAuth } = harness(
      () =>
        Promise.resolve([
          server('a'),
          { ...server('b'), status: 'needs_auth' as const },
        ]),
      { forgotNeedsAuth: true },
    );
    const retired = vi.spyOn(sessions, 'markStaleWhere');

    await service.list(AgentKind.Claude, cwd, { refresh: true });
    await vi.waitFor(() => expect(retired).toHaveBeenCalled());

    expect(forgetMcpNeedsAuth).toHaveBeenCalledWith({
      servers: ['a'],
      configDir: null,
    });
    expect(retired).toHaveBeenCalledWith(
      AgentKind.Claude,
      expect.any(Function),
      'a is connected now',
      'mcp',
    );
  });

  it('still answers the re-check when clearing the record throws', async () => {
    const cwd = realDir();
    const { service, sessions } = harness(
      () => Promise.resolve([server('a')]),
      {
        probeHealth: { status: 'connected', detail: null },
        forgotNeedsAuth: 'throws',
      },
    );
    const retired = vi.spyOn(sessions, 'markStaleWhere');

    const listing = await service.recheckServer(AgentKind.Claude, cwd, 'a');

    expect(listing.servers.find((row) => row.name === 'a')?.status).toBe(
      'connected',
    );
    expect(retired).not.toHaveBeenCalled();
  });
});

describe('AgentMcpService — which kept sessions an MCP change retires', () => {
  /** The predicate the service handed the registry, applied to sessions. */
  async function reached(
    options: HarnessOptions,
    change: 'toggle' | 'signIn',
    folders: string[],
  ): Promise<(session: { cwd: string; configDir: string | null }) => boolean> {
    const { service, sessions } = harness(() => Promise.resolve([]), options);
    vi.spyOn(sessions, 'cwdsOf').mockReturnValue(folders);
    const mark = vi.spyOn(sessions, 'markStaleWhere');
    await service.retireSessionsReachedBy(
      AgentKind.Claude,
      change,
      '/repo/app',
      '/profiles/a',
      'changed',
    );
    return mark.mock.calls[0]![1];
  }

  it('reaches every folder of the same repository, under the same profile only', async () => {
    const reach = await reached(
      {
        changeReach: {
          toggle: { where: 'repository', perProfile: true },
          signIn: { where: 'folder', perProfile: true },
        },
        repositories: {
          '/repo/app': '/repo',
          '/repo/lib': '/repo',
          '/worktrees/task': '/repo',
          '/elsewhere': '/elsewhere',
        },
      },
      'toggle',
      ['/repo/app', '/repo/lib', '/worktrees/task', '/elsewhere'],
    );

    expect(reach({ cwd: '/repo/lib', configDir: '/profiles/a' })).toBe(true);
    expect(reach({ cwd: '/worktrees/task', configDir: '/profiles/a' })).toBe(
      true,
    );
    expect(reach({ cwd: '/elsewhere', configDir: '/profiles/a' })).toBe(false);
    expect(reach({ cwd: '/repo/lib', configDir: '/profiles/b' })).toBe(false);
    expect(reach({ cwd: '/repo/lib', configDir: null })).toBe(false);
  });

  it('reaches every profile when the CLI keeps the state outside any profile', async () => {
    const reach = await reached(
      {
        changeReach: {
          toggle: { where: 'repository', perProfile: false },
          signIn: { where: 'repository', perProfile: false },
        },
        repositories: { '/repo/app': '/repo', '/repo/lib': '/repo' },
      },
      'signIn',
      ['/repo/app', '/repo/lib'],
    );

    expect(reach({ cwd: '/repo/lib', configDir: '/profiles/b' })).toBe(true);
    expect(reach({ cwd: '/repo/lib', configDir: null })).toBe(true);
  });

  it('reaches every folder of the profile for a change that belongs to the profile', async () => {
    const reach = await reached(
      {
        changeReach: {
          toggle: { where: 'folder', perProfile: true },
          signIn: { where: 'everywhere', perProfile: true },
        },
      },
      'signIn',
      ['/repo/app', '/anywhere'],
    );

    expect(reach({ cwd: '/anywhere', configDir: '/profiles/a' })).toBe(true);
    expect(reach({ cwd: '/anywhere', configDir: '/profiles/b' })).toBe(false);
  });

  it('reaches only the folder itself for a folder-scoped change', async () => {
    const reach = await reached({}, 'toggle', ['/repo/app', '/repo/lib']);

    expect(reach({ cwd: '/repo/app', configDir: '/profiles/a' })).toBe(true);
    expect(reach({ cwd: '/repo/lib', configDir: '/profiles/a' })).toBe(false);
  });

  it('matches a folder whose repository cannot be read as itself alone', async () => {
    const reach = await reached(
      {
        changeReach: {
          toggle: { where: 'repository', perProfile: true },
          signIn: { where: 'folder', perProfile: true },
        },
        repositories: { '/repo/app': '/repo', '/repo/lib': 'throws' },
      },
      'toggle',
      ['/repo/app', '/repo/lib'],
    );

    expect(reach({ cwd: '/repo/app', configDir: '/profiles/a' })).toBe(true);
    expect(reach({ cwd: '/repo/lib', configDir: '/profiles/a' })).toBe(false);
  });

  // The two callers each take THEIR change's reach — a toggle the toggle's, a
  // connect the sign-in's. Distinct reaches make a swap observable.
  const DISTINCT = {
    changeReach: {
      toggle: { where: 'everywhere', perProfile: false },
      signIn: { where: 'folder', perProfile: true },
    },
  } satisfies HarnessOptions;

  it("retires a toggle's sessions by the toggle's reach", async () => {
    const cwd = realDir();
    const { service, sessions } = harness(
      () => Promise.resolve([server('a')]),
      DISTINCT,
    );
    const mark = vi.spyOn(sessions, 'markStaleWhere');

    await service.setEnabled(AgentKind.Claude, cwd, 'a', false);

    const reach = mark.mock.calls[0]![1];
    expect(reach({ cwd: '/anywhere', configDir: '/another-profile' })).toBe(
      true,
    );
  });

  it("retires a connect's sessions by the sign-in's reach", async () => {
    const cwd = realDir();
    const { service, sessions } = harness(() => Promise.resolve([]), {
      ...DISTINCT,
      probeHealth: { status: 'connected', detail: null },
      forgotNeedsAuth: true,
    });
    const mark = vi.spyOn(sessions, 'markStaleWhere');

    await service.recheckServerHealth(AgentKind.Claude, cwd, 'figma');

    const reach = mark.mock.calls[0]![1];
    expect(reach({ cwd, configDir: null })).toBe(true);
    expect(reach({ cwd: '/anywhere', configDir: null })).toBe(false);
  });
});

describe('AgentMcpService — a sign-in seen in one folder', () => {
  it('reaches the other folders of the profile that still ask for it, and no other profile', async () => {
    const here = realDir();
    const there = realDir();
    const otherProfile = realDir();
    const { service } = harness(
      () =>
        Promise.resolve([
          { ...server('figma'), status: 'needs_auth' as const },
        ]),
      {
        probeHealth: { status: 'connected', detail: null },
        changeReach: {
          toggle: { where: 'folder', perProfile: true },
          signIn: { where: 'everywhere', perProfile: true },
        },
      },
    );
    await service.list(AgentKind.Claude, here);
    await service.list(AgentKind.Claude, there);
    await service.list(AgentKind.Claude, there, { configDir: otherProfile });

    await service.recheckServer(AgentKind.Claude, here, 'figma');

    const same = await service.list(AgentKind.Claude, there);
    const other = await service.list(AgentKind.Claude, there, {
      configDir: otherProfile,
    });
    expect(same.servers[0]?.status).toBe('connected');
    expect(other.servers[0]?.status).toBe('needs_auth');
  });

  it('leaves a same-named server alone where it points somewhere else', async () => {
    const here = realDir();
    const there = realDir();
    const { service } = harness(
      ({ cwd }) =>
        Promise.resolve([
          {
            ...server('figma'),
            target: cwd === here ? 'https://mcp.figma.com' : 'npx local-figma',
            status: 'needs_auth' as const,
          },
        ]),
      {
        probeHealth: { status: 'connected', detail: null },
        changeReach: {
          toggle: { where: 'folder', perProfile: true },
          signIn: { where: 'everywhere', perProfile: true },
        },
      },
    );
    await service.list(AgentKind.Claude, here);
    await service.list(AgentKind.Claude, there);

    await service.recheckServer(AgentKind.Claude, here, 'figma');

    expect(
      (await service.list(AgentKind.Claude, there)).servers[0]?.status,
    ).toBe('needs_auth');
  });

  it('corrects another folder’s harvest, which a read serves once nothing is cached', async () => {
    const here = realDir();
    const there = realDir();
    const harvest = emptyHarvest();
    // A target on the harvest row: claude's own turn reports carry none, and
    // such a row is judged by its folder's cached reading instead.
    harvest.record(AgentKind.Claude, there, null, [
      { ...server('figma'), status: 'needs_auth' },
    ]);
    const { service } = harness(
      () =>
        Promise.resolve([
          { ...server('figma'), status: 'needs_auth' as const },
        ]),
      {
        harvest,
        probeHealth: { status: 'connected', detail: null },
        changeReach: {
          toggle: { where: 'folder', perProfile: true },
          signIn: { where: 'everywhere', perProfile: true },
        },
      },
    );
    await service.list(AgentKind.Claude, here);

    await service.recheckServer(AgentKind.Claude, here, 'figma');

    expect(
      (await service.list(AgentKind.Claude, there)).servers[0]?.status,
    ).toBe('connected');
  });

  it('spreads nothing when the sign-in folder has no reading naming the server', async () => {
    // Nothing to compare a same-named server elsewhere against, so nothing is
    // claimed about it.
    const here = realDir();
    const there = realDir();
    const { service } = harness(
      () =>
        Promise.resolve([
          { ...server('figma'), status: 'needs_auth' as const },
        ]),
      {
        probeHealth: { status: 'connected', detail: null },
        changeReach: {
          toggle: { where: 'folder', perProfile: true },
          signIn: { where: 'everywhere', perProfile: true },
        },
      },
    );
    await service.list(AgentKind.Claude, there);

    await service.recheckServerHealth(AgentKind.Claude, here, 'figma');

    expect(
      (await service.list(AgentKind.Claude, there)).servers[0]?.status,
    ).toBe('needs_auth');
  });

  it('stays in its own folder for a CLI whose sign-ins are per folder', async () => {
    const here = realDir();
    const there = realDir();
    const { service } = harness(
      () =>
        Promise.resolve([
          { ...server('figma'), status: 'needs_auth' as const },
        ]),
      { probeHealth: { status: 'connected', detail: null } },
    );
    await service.list(AgentKind.Claude, there);

    await service.recheckServer(AgentKind.Claude, here, 'figma');

    expect(
      (await service.list(AgentKind.Claude, there)).servers[0]?.status,
    ).toBe('needs_auth');
  });
});

describe('AgentMcpService — a turn that started without a server shown as connected', () => {
  const needsAuth = (name: string): AgentMcpServer => ({
    ...server(name),
    status: 'needs_auth',
  });

  it('names it and clears the record that held it back', async () => {
    const cwd = realDir();
    const { service, forgetMcpNeedsAuth } = harness(
      () => Promise.resolve([server('figma'), server('linear')]),
      { forgotNeedsAuth: true },
    );
    await service.list(AgentKind.Claude, cwd);
    forgetMcpNeedsAuth.mockClear();

    const seen = await service.observeTurnServers(AgentKind.Claude, cwd, null, [
      needsAuth('figma'),
      server('linear'),
      needsAuth('never-signed-in'),
    ]);

    expect(seen).toEqual({ missing: ['figma'], cleared: ['figma'] });
    expect(forgetMcpNeedsAuth).toHaveBeenCalledWith({
      servers: ['figma'],
      configDir: null,
    });
  });

  it('says nothing about a server geniro never saw connected', async () => {
    const cwd = realDir();
    const { service, forgetMcpNeedsAuth } = harness(
      () => Promise.resolve([needsAuth('figma')]),
      { forgotNeedsAuth: true },
    );
    await service.list(AgentKind.Claude, cwd);
    forgetMcpNeedsAuth.mockClear();

    const seen = await service.observeTurnServers(AgentKind.Claude, cwd, null, [
      needsAuth('figma'),
    ]);

    expect(seen).toEqual({ missing: [], cleared: [] });
    expect(forgetMcpNeedsAuth).not.toHaveBeenCalled();
  });

  it('does not count a reading taken under another profile', async () => {
    const cwd = realDir();
    const otherProfile = realDir();
    const { service } = harness(() => Promise.resolve([server('figma')]), {
      forgotNeedsAuth: true,
    });
    await service.list(AgentKind.Claude, cwd, { configDir: otherProfile });

    const seen = await service.observeTurnServers(AgentKind.Claude, cwd, null, [
      needsAuth('figma'),
    ]);

    expect(seen.missing).toEqual([]);
  });

  it('names it without claiming a clear when the CLI held no record — and still retires the session', async () => {
    // A process started before a sign-in made outside geniro holds no record,
    // and would go on without the server if only a clear retired it.
    const cwd = realDir();
    // A sign-in that reaches every folder, so a retire taken from it would be
    // visible in the folder assertions below.
    const { service, sessions } = harness(
      () => Promise.resolve([server('figma')]),
      {
        changeReach: {
          toggle: { where: 'folder', perProfile: true },
          signIn: { where: 'everywhere', perProfile: false },
        },
      },
    );
    await service.list(AgentKind.Claude, cwd);
    const mark = vi.spyOn(sessions, 'markStaleWhere');

    const seen = await service.observeTurnServers(AgentKind.Claude, cwd, null, [
      needsAuth('figma'),
    ]);

    expect(seen).toEqual({ missing: ['figma'], cleared: [] });
    expect(mark).toHaveBeenCalledTimes(1);
    const reach = mark.mock.calls[0]![1];
    expect(reach({ cwd, configDir: null })).toBe(true);
    // Only this folder, under this profile: nothing says another process
    // went without the server.
    expect(reach({ cwd: '/elsewhere', configDir: null })).toBe(false);
    expect(reach({ cwd, configDir: '/another-profile' })).toBe(false);
  });

  it('answers the transcript sentence for what it saw, and nothing when it saw nothing', async () => {
    const cwd = realDir();
    const { service } = harness(() => Promise.resolve([server('figma')]), {
      forgotNeedsAuth: true,
    });
    await service.list(AgentKind.Claude, cwd);

    expect(
      await service.turnMismatchNotice(AgentKind.Claude, cwd, null, [
        server('figma'),
      ]),
    ).toBeNull();
    expect(
      await service.turnMismatchNotice(AgentKind.Claude, cwd, null, [
        needsAuth('figma'),
      ]),
    ).toMatch(/^figma showed as connected .* Geniro cleared that/);
  });
});

describe('AgentMcpService — account connectors a turn did not load', () => {
  const turnOf = (disabled: string[] = []) => ({
    allowListed: false,
    disabled,
  });

  function connectorHarness(
    listing: AgentMcpServer[] = [server('claude.ai Slack'), server('figma')],
  ) {
    return harness(() => Promise.resolve(listing), {
      accountConnectorPrefix: 'claude.ai ',
    });
  }

  it('counts a connector a reading of this profile shows connected and the turn did not load', async () => {
    const cwd = realDir();
    const { service, sessions } = connectorHarness();
    await service.list(AgentKind.Claude, cwd);
    const marked = vi.spyOn(sessions, 'markStaleWhere');

    const seen = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      [server('figma')],
      turnOf(),
    );

    expect(seen).toEqual({
      missing: ['claude.ai Slack'],
      cleared: [],
      connectors: ['claude.ai Slack'],
    });
    expect(marked).toHaveBeenCalledTimes(1);
  });

  it('reads this folder’s own listing first, where a connector can be switched off for the folder', async () => {
    const here = realDir();
    const there = realDir();
    const { service, sessions } = harness(
      ({ cwd }) =>
        Promise.resolve(
          cwd === here
            ? [{ ...server('claude.ai Slack'), status: 'disabled' as const }]
            : [server('claude.ai Slack')],
        ),
      { accountConnectorPrefix: 'claude.ai ' },
    );
    await service.list(AgentKind.Claude, there);
    await service.list(AgentKind.Claude, here);
    const marked = vi.spyOn(sessions, 'markStaleWhere');

    const seen = await service.observeTurnServers(
      AgentKind.Claude,
      here,
      null,
      [],
      turnOf(),
    );

    expect(seen.missing).toEqual([]);
    expect(marked).not.toHaveBeenCalled();
  });

  it('retires the session of the folder the turn ran in, from a reading taken in another', async () => {
    const here = realDir();
    const there = realDir();
    const { service, sessions } = connectorHarness();
    await service.list(AgentKind.Claude, there);
    const marked = vi.spyOn(sessions, 'markStaleWhere');

    await service.observeTurnServers(
      AgentKind.Claude,
      here,
      null,
      [],
      turnOf(),
    );

    expect(marked).toHaveBeenCalledTimes(1);
    const reach = marked.mock.calls[0]![1];
    expect(reach({ cwd: here, configDir: null })).toBe(true);
    expect(reach({ cwd: there, configDir: null })).toBe(false);
  });

  it('says nothing about a connector off for every agent, and restarts no session for it', async () => {
    const cwd = realDir();
    const { service, sessions, accounts } = harness(
      () => Promise.resolve([server('claude.ai Slack')]),
      { accountConnectorPrefix: 'claude.ai ', accounts: true },
    );
    await service.list(AgentKind.Claude, cwd);
    accounts.set(AgentKind.Claude, null, true);
    const marked = vi.spyOn(sessions, 'markStaleWhere');

    const seen = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      [],
      turnOf(),
    );

    expect(seen.missing).toEqual([]);
    expect(marked).not.toHaveBeenCalled();
  });

  it('says nothing about a turn that was allow-listed, which loads on purpose only what it names', async () => {
    const cwd = realDir();
    const { service, sessions } = connectorHarness();
    await service.list(AgentKind.Claude, cwd);
    const marked = vi.spyOn(sessions, 'markStaleWhere');

    const seen = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      [server('figma')],
      { allowListed: true, disabled: [] },
    );

    expect(seen.missing).toEqual([]);
    expect(marked).not.toHaveBeenCalled();
  });

  it('does not count a connector the turn switched off on purpose', async () => {
    const cwd = realDir();
    const { service, sessions } = connectorHarness();
    await service.list(AgentKind.Claude, cwd);
    const marked = vi.spyOn(sessions, 'markStaleWhere');

    const seen = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      [server('figma')],
      turnOf(['claude.ai Slack']),
    );

    expect(seen.missing).toEqual([]);
    expect(marked).not.toHaveBeenCalled();
  });

  it('says nothing when the turn reported a connector of its own', async () => {
    const cwd = realDir();
    const { service } = connectorHarness();
    await service.list(AgentKind.Claude, cwd);

    const seen = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      [server('claude.ai Slack'), server('figma')],
      turnOf(),
    );

    expect(seen.missing).toEqual([]);
  });

  it('says nothing from a reading older than the TTL', async () => {
    const cwd = realDir();
    const { service, setNow } = connectorHarness();
    await service.list(AgentKind.Claude, cwd);
    setNow(1_000 + 6 * 60_000);

    const seen = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      [server('figma')],
      turnOf(),
    );

    expect(seen.missing).toEqual([]);
  });

  it('says nothing from a reading taken under another profile', async () => {
    const cwd = realDir();
    const otherProfile = realDir();
    const { service } = connectorHarness();
    await service.list(AgentKind.Claude, cwd, { configDir: otherProfile });

    const seen = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      [server('figma')],
      turnOf(),
    );

    expect(seen.missing).toEqual([]);
  });

  it('names a connector once while the reading that showed it lasts', async () => {
    const cwd = realDir();
    const { service } = connectorHarness();
    await service.list(AgentKind.Claude, cwd);

    const first = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      [server('figma')],
      turnOf(),
    );
    const second = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      [server('figma')],
      turnOf(),
    );

    expect(first.missing).toEqual(['claude.ai Slack']);
    expect(second.missing).toEqual([]);
  });
});

describe('AgentMcpService — repeated turn reports of the same missing server', () => {
  it('names a missing server once while the reading that showed it connected lasts', async () => {
    const cwd = realDir();
    const { service, setNow } = harness(() =>
      Promise.resolve([server('figma')]),
    );
    await service.list(AgentKind.Claude, cwd);
    const report = [{ ...server('figma'), status: 'needs_auth' as const }];

    const first = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      report,
    );
    const second = await service.observeTurnServers(
      AgentKind.Claude,
      cwd,
      null,
      report,
    );

    expect(first.missing).toEqual(['figma']);
    expect(second.missing).toEqual([]);
    setNow(1_000 + 6 * 60_000);
    await service.list(AgentKind.Claude, cwd, { refresh: true });
    expect(
      (await service.observeTurnServers(AgentKind.Claude, cwd, null, report))
        .missing,
    ).toEqual(['figma']);
  });
});

describe('AgentMcpService — knownStatus', () => {
  function knownStatusService(listingUnavailableReason: string | null = null): {
    service: AgentMcpService;
    harvest: McpHarvestStore;
    folderless: string;
    listMcpServers: ReturnType<typeof vi.fn>;
    resolveVersion: ReturnType<typeof vi.fn>;
  } {
    const folderless = join(realDir(), 'folderless');
    const harvest = emptyHarvest();
    const listMcpServers = vi.fn(() =>
      Promise.resolve({ ok: true as const, servers: [server('cached')] }),
    );
    const resolveVersion = vi.fn(() => Promise.resolve('2.1.220'));
    const adapter = {
      listMcpServers,
      forgetMcpNeedsAuth: () => Promise.resolve([]),
      readMcpServerSources: () =>
        Promise.resolve({ sources: [], unreadable: [] }),
      readMcpFolderFacts: () =>
        Promise.resolve({
          disabled: [],
          lockedOff: [],
          origins: {},
          interactiveOnlyNote: null,
          plugins: [],
        }),
      getConfig: () => ({
        mcp: {
          listingUnavailableReason,
          toggleUnavailableReason: null,
          approveUnavailableReason: null,
          turnToggleUnavailableReason: null,
          userDisabledReason: 'you switched it off yourself',
          changeReach: {
            toggle: { where: 'folder', perProfile: true },
            signIn: { where: 'folder', perProfile: true },
          },
        },
      }),
    } as unknown as AgentAdapter;
    const service = new AgentMcpService(
      { for: () => adapter } as unknown as AgentAdapterRegistry,
      new ProcessRegistry(),
      new AgentVersionService(),
      harvest,
      new AgentSessionRegistry(),
      {
        now: () => 5_000,
        resolveVersionFn: resolveVersion,
        folderlessDir: folderless,
      },
    );
    return { service, harvest, folderless, listMcpServers, resolveVersion };
  }

  it('reads the folderless harvest without dialling or resolving a version', () => {
    const { service, harvest, folderless, listMcpServers, resolveVersion } =
      knownStatusService();
    // The service creates its folderless directory on first use; the harvest
    // key is its canonical path.
    service.knownStatus(AgentKind.Claude, null);
    harvest.record('claude', realpathSync(folderless), null, [
      { ...server('gmail'), status: 'needs_auth' },
    ]);

    const known = service.knownStatus(AgentKind.Claude, null);

    expect(known.servers?.map((row) => [row.name, row.status])).toEqual([
      ['gmail', 'needs_auth'],
    ]);
    expect(known.checkedAt).toBeNull();
    expect(listMcpServers).not.toHaveBeenCalled();
    expect(resolveVersion).not.toHaveBeenCalled();
  });

  it('answers from the cache of a finished listing, with its time, and asks nothing more', async () => {
    const { service, listMcpServers } = knownStatusService();
    await service.list(AgentKind.Claude, null);

    const known = service.knownStatus(AgentKind.Claude, null);

    expect(known.servers?.map((row) => row.name)).toEqual(['cached']);
    expect(known.checkedAt).toBe(new Date(5_000).toISOString());
    expect(listMcpServers).toHaveBeenCalledTimes(1);
  });

  it('knows nothing for a profile that does not exist or a CLI that cannot be listed', () => {
    const missing = knownStatusService();
    expect(
      missing.service.knownStatus(
        AgentKind.Claude,
        join(realDir(), 'gone-profile'),
      ),
    ).toEqual({ servers: null, checkedAt: null });
    const unlisted = knownStatusService('this CLI has no listing');
    expect(unlisted.service.knownStatus(AgentKind.Claude, null)).toEqual({
      servers: null,
      checkedAt: null,
    });
  });
});

describe('AgentMcpService — MCP servers off for every agent', () => {
  const needsAuth = {
    ...server('claude.ai Slack'),
    status: 'needs_auth' as const,
  };
  const connectors = () =>
    harness(
      () =>
        Promise.resolve([
          server('claude.ai Gmail'),
          needsAuth,
          server('codegraph'),
        ]),
      { accountConnectorPrefix: 'claude.ai ', accounts: true },
    );

  it('keeps their rows once the folder’s listing comes from a turn that ran without them', async () => {
    const cwd = realDir();
    const { service, accounts, harvest, setNow } = connectors();
    await service.list(AgentKind.Claude, cwd);
    accounts.set(AgentKind.Claude, null, true);
    setNow(1_000 + 6 * 60_000);
    harvest.record(AgentKind.Claude, cwd, null, [server('codegraph')]);

    const listing = await service.list(AgentKind.Claude, cwd);

    expect(listing.servers.map((row) => row.name)).toEqual([
      'codegraph',
      'claude.ai Gmail',
      'claude.ai Slack',
    ]);
  });

  it('knows the account’s MCP servers from the turns of any folder, until the CLI’s own listing says which are left', async () => {
    const { service, harvest, setNow, listMcpServers } = connectors();
    const names = (): string[] =>
      service.knownAccountConnections(AgentKind.Claude).map((row) => row.name);
    harvest.record(AgentKind.Claude, '/a', null, [
      server('claude.ai Removed'),
      server('codegraph'),
    ]);
    harvest.record(AgentKind.Claude, '/b', '/profiles/work', [
      server('claude.ai Work'),
    ]);
    expect(names().sort()).toEqual(['claude.ai Removed', 'claude.ai Work']);
    expect(listMcpServers).not.toHaveBeenCalled();

    setNow(Date.now() + 1_000);
    await service.list(AgentKind.Claude, null, { refresh: true });

    expect(names().sort()).toEqual([
      'claude.ai Gmail',
      'claude.ai Slack',
      'claude.ai Work',
    ]);
  });

  it('starts none of them to list a folder, to look up where the others are reached, or to check one’s health', async () => {
    const { service, accounts, listMcpServers, readMcpServerHealth } =
      connectors();
    accounts.set(AgentKind.Claude, 'claude.ai Gmail', true);

    await service.listedTargetsOf(AgentKind.Claude, realDir(), null, {
      accountConnectors: ['claude.ai Gmail'],
      inFolder: [],
    });
    expect(listMcpServers).not.toHaveBeenCalled();

    await service.listedTargetsOf(AgentKind.Claude, realDir(), null, {
      accountConnectors: ['claude.ai Gmail', 'claude.ai Slack'],
      inFolder: [],
    });
    accounts.set(AgentKind.Claude, null, true);
    await service.list(AgentKind.Claude, null, { refresh: true });
    expect(
      listMcpServers.mock.calls.map(
        ([input]) => (input as { accountsOff?: unknown }).accountsOff,
      ),
    ).toEqual([
      { all: false, names: ['claude.ai Gmail'] },
      { all: true, names: ['claude.ai Gmail'] },
    ]);

    await service.recheckServerHealth(
      AgentKind.Claude,
      realDir(),
      'claude.ai Slack',
    );
    expect(readMcpServerHealth).not.toHaveBeenCalled();
  });

  it('still names them after all were switched off, turns ran without them and the CLI listed what is left', async () => {
    const cwd = realDir();
    const start = Date.now();
    let loaded = [server('claude.ai Gmail'), needsAuth, server('codegraph')];
    const { service, accounts, harvest, setNow } = harness(
      () => Promise.resolve(loaded),
      { accountConnectorPrefix: 'claude.ai ', accounts: true },
    );
    const known = (): string[] =>
      service
        .knownAccountConnections(AgentKind.Claude)
        .map((row) => row.name)
        .sort();
    setNow(start - 3_000);
    await service.list(AgentKind.Claude, cwd);
    setNow(start - 2_000);
    accounts.set(
      AgentKind.Claude,
      null,
      true,
      service.accountConnectionsByProfile(AgentKind.Claude),
    );
    loaded = [server('codegraph')];
    harvest.record(AgentKind.Claude, cwd, null, loaded);
    setNow(start + 60_000);
    await service.list(AgentKind.Claude, cwd, { refresh: true });

    expect(known()).toEqual(['claude.ai Gmail', 'claude.ai Slack']);

    setNow(start + 61_000);
    accounts.set(
      AgentKind.Claude,
      null,
      false,
      service.accountConnectionsByProfile(AgentKind.Claude),
    );
    expect(known()).toEqual(['claude.ai Gmail', 'claude.ai Slack']);

    loaded = [server('claude.ai Gmail'), server('codegraph')];
    setNow(start + 62_000);
    expect(
      (await service.list(AgentKind.Claude, cwd)).servers.map(
        (row) => row.name,
      ),
    ).toEqual(['claude.ai Gmail', 'codegraph']);
    await service.list(AgentKind.Claude, null, { refresh: true });
    expect(known()).toEqual(['claude.ai Gmail']);
  });

  it('marks the row of one this profile was never read to have, so the list can keep it apart from the account', async () => {
    const { service, accounts } = connectors();
    await service.list(AgentKind.Claude, null);
    accounts.set(AgentKind.Claude, 'claude.ai Elsewhere', true);

    const listing = await service.list(AgentKind.Claude, null);

    expect(
      listing.servers.map(({ name, offOnly }) => [name, offOnly ?? false]),
    ).toEqual([
      ['claude.ai Gmail', false],
      ['claude.ai Slack', false],
      ['codegraph', false],
      ['claude.ai Elsewhere', true],
    ]);
  });

  it('keeps the row of one this profile has under the account while it is off', async () => {
    const { service, accounts, harvest, setNow } = connectors();
    await service.list(AgentKind.Claude, null);
    accounts.set(
      AgentKind.Claude,
      'claude.ai Gmail',
      true,
      service.accountConnectionsByProfile(AgentKind.Claude),
    );
    setNow(1_000 + 6 * 60_000);
    harvest.record(AgentKind.Claude, '/somewhere', null, [server('codegraph')]);

    const listing = await service.list(AgentKind.Claude, null, {
      refresh: true,
    });

    expect(
      listing.servers.find(({ name }) => name === 'claude.ai Gmail')?.offOnly ??
        false,
    ).toBe(false);
  });

  it('asks nobody to sign in to one', async () => {
    const { service, accounts } = connectors();
    await service.list(AgentKind.Claude, null);
    accounts.set(AgentKind.Claude, 'claude.ai Slack', true);

    expect(
      service
        .knownStatus(AgentKind.Claude, null)
        .servers?.map((row) => row.name),
    ).toEqual(['claude.ai Gmail', 'codegraph']);
  });
});
