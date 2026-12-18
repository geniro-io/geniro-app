import { describe, expect, it } from 'vitest';

import {
  CODEX_APPS_LOCKED_TOGGLE_REASON,
  CODEX_APPS_PROJECT_TOGGLE_REASON,
  CODEX_BUILTIN_SIGN_IN_REASON,
  CODEX_BUILTIN_TOGGLE_REASON,
  CODEX_MCP_STATUS_MAX_PAGES,
  CODEX_PROJECT_TOGGLE_REASON,
} from '../codex.const';
import {
  CodexMcpListing,
  codexMcpRow,
  codexMcpStatus,
  codexMcpToggleTarget,
  codexTurnMcpOverrides,
  codexTurnToggleReason,
  readCodexAppsFeature,
  readCodexMcpConfig,
  readCodexMcpLayerSources,
  readCodexMcpServerStatus,
  readCodexUserMcpLayer,
} from './codex-mcp.utils';

const USER_LAYER = {
  name: { type: 'user', file: '/home/u/.codex/config.toml', profile: null },
  version: 'sha256:x',
};
const PROJECT_LAYER = {
  name: { type: 'project', dotCodexFolder: '/repo/.codex' },
  version: 'sha256:y',
};

/** A `config/read` result as codex 0.161.0 answers it, trimmed. */
const CONFIG_RESULT = {
  config: {
    mcp_servers: {
      playwright: {
        command: 'npx',
        args: ['@playwright/mcp@latest'],
        env: { SECRET_TOKEN: 'must-never-surface' },
        enabled: true,
      },
      'playwright-2': { command: 'npx', enabled: false },
      linear: { url: 'https://mcp.linear.app/mcp' },
      local: { command: './tool' },
    },
  },
  origins: {
    'mcp_servers.playwright.command': USER_LAYER,
    'mcp_servers.playwright.env.SECRET_TOKEN': USER_LAYER,
    'mcp_servers.playwright-2.command': USER_LAYER,
    'mcp_servers.linear.url': USER_LAYER,
    'mcp_servers.local.command': PROJECT_LAYER,
  },
  layers: null,
};

/** `McpServerStatus` entries as an ephemeral thread's listing reports them (0.161.0). */
function status(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'x',
    runtimeStatus: 'connected',
    pluginId: null,
    httpOrigin: null,
    serverInfo: null,
    serverCapabilities: null,
    tools: {},
    toolsError: null,
    resources: [],
    resourceTemplates: [],
    authStatus: 'unsupported',
    ...overrides,
  };
}

const PAGE = [
  status({
    name: 'codex_apps',
    httpOrigin: 'https://chatgpt.com',
    authStatus: 'bearerToken',
    tools: { a: {}, b: {}, c: {} },
  }),
  status({
    name: 'code-review',
    runtimeStatus: 'disabled',
    pluginId: 'code-review@openai-bundled',
  }),
  status({ name: 'playwright', tools: { navigate: {}, click: {} } }),
  status({ name: 'playwright-2', runtimeStatus: 'disabled' }),
  status({
    name: 'linear',
    runtimeStatus: 'authenticationRequired',
    httpOrigin: 'https://mcp.linear.app',
    authStatus: 'notLoggedIn',
  }),
  status({ name: 'local', runtimeStatus: 'failed', toolsError: 'boom' }),
];

const line = (frame: unknown): string => `${JSON.stringify(frame)}\n`;

/** {@link CONFIG_RESULT} with `features.apps` set in the given layer. */
function withAppsFeature(
  enabled: boolean,
  layer: unknown = USER_LAYER,
): Record<string, unknown> {
  const origins: Record<string, unknown> = {
    ...CONFIG_RESULT.origins,
    'features.apps': layer,
  };
  return {
    ...CONFIG_RESULT,
    config: { ...CONFIG_RESULT.config, features: { apps: enabled } },
    origins,
  };
}

const PROFILE_LAYER = {
  name: { type: 'user', file: '/home/u/.codex/profiles/p.toml', profile: 'p' },
  version: 'sha256:p',
};
const MANAGED_LAYER = {
  name: { type: 'mdm', domain: 'com.openai.codex' },
  version: 'sha256:m',
};

describe('readCodexMcpConfig', () => {
  it('places each server in the layer that DEFINES it, with its own enabled flag', () => {
    const config = readCodexMcpConfig(CONFIG_RESULT);
    expect(config.get('playwright')).toMatchObject({
      layer: 'user',
      enabled: true,
      command: 'npx',
    });
    expect(config.get('playwright-2')).toMatchObject({
      layer: 'user',
      enabled: false,
    });
    expect(config.get('linear')).toMatchObject({
      layer: 'user',
      url: 'https://mcp.linear.app/mcp',
    });
    expect(config.get('local')).toMatchObject({ layer: 'project' });
  });

  it('reads a server none of whose keys has an origin as a layer it never writes', () => {
    const config = readCodexMcpConfig({
      config: { mcp_servers: { orphan: { command: 'x' } } },
      origins: {},
    });
    expect(config.get('orphan')?.layer).toBe('other');
  });

  it('answers an empty map for a result without servers', () => {
    expect(readCodexMcpConfig(null).size).toBe(0);
    expect(readCodexMcpConfig({ config: {} }).size).toBe(0);
  });
});

describe('codexMcpStatus', () => {
  const read = (overrides: Record<string, unknown>) =>
    readCodexMcpServerStatus(status(overrides))!;

  it.each([
    ['connected', 'connected'],
    ['starting', 'loading'],
    ['authenticationRequired', 'needs_auth'],
    ['failed', 'failed'],
    ['cancelled', 'failed'],
    ['disabled', 'disabled'],
    ['notStarted', 'unknown'],
  ])('maps the thread’s %s to %s', (runtime, expected) => {
    expect(codexMcpStatus(read({ runtimeStatus: runtime }), null).status).toBe(
      expected,
    );
  });

  it('lets the config’s own enabled=false outrank a live connection', () => {
    expect(
      codexMcpStatus(read({ runtimeStatus: 'connected' }), {
        layer: 'user',
        enabled: false,
      }).status,
    ).toBe('disabled');
  });

  it('falls back to the sign-in state and discovery failure without a thread', () => {
    expect(
      codexMcpStatus(
        read({ runtimeStatus: null, authStatus: 'notLoggedIn' }),
        null,
      ).status,
    ).toBe('needs_auth');
    expect(
      codexMcpStatus(read({ runtimeStatus: null, toolsError: 'nope' }), null),
    ).toEqual({ status: 'failed', detail: 'nope' });
    expect(codexMcpStatus(read({ runtimeStatus: null }), null).status).toBe(
      'unknown',
    );
  });
});

describe('readCodexAppsFeature', () => {
  it('reads nothing when no layer sets the flag', () => {
    expect(readCodexAppsFeature(CONFIG_RESULT)).toEqual({
      enabled: null,
      layer: null,
    });
    expect(readCodexAppsFeature(null)).toEqual({ enabled: null, layer: null });
  });

  it('reads the flag and the layer that sets it', () => {
    expect(readCodexAppsFeature(withAppsFeature(false))).toEqual({
      enabled: false,
      layer: 'user',
    });
    expect(readCodexAppsFeature(withAppsFeature(true, PROJECT_LAYER))).toEqual({
      enabled: true,
      layer: 'project',
    });
    expect(
      readCodexAppsFeature(withAppsFeature(false, MANAGED_LAYER)).layer,
    ).toBe('other');
  });

  it('reads a profile’s user layer as one the switch cannot outrank', () => {
    expect(
      readCodexAppsFeature(withAppsFeature(false, PROFILE_LAYER)).layer,
    ).toBe('other');
  });
});

describe('codexMcpRow', () => {
  const config = readCodexMcpConfig(CONFIG_RESULT);
  const rowOf = (name: string, configResult: unknown = CONFIG_RESULT) => {
    const entry = PAGE.find((s) => s.name === name)!;
    return codexMcpRow(
      readCodexMcpServerStatus(entry)!,
      config.get(name) ?? null,
      readCodexAppsFeature(configResult),
    );
  };

  it('offers a switch for a server codex’s user config defines', () => {
    expect(rowOf('playwright')).toMatchObject({
      status: 'connected',
      transport: 'stdio',
      target: 'npx',
      toolCount: 2,
      plugin: null,
      toggleUnavailableReason: null,
    });
    expect(rowOf('playwright')).not.toHaveProperty('signInUnavailableReason');
  });

  it('offers the built-in Apps server a switch but no sign-in', () => {
    expect(rowOf('codex_apps')).toMatchObject({
      status: 'connected',
      transport: 'http',
      target: 'https://chatgpt.com',
      toolCount: 3,
      toggleUnavailableReason: null,
      signInUnavailableReason: CODEX_BUILTIN_SIGN_IN_REASON,
    });
    expect(
      rowOf('codex_apps', withAppsFeature(true)).toggleUnavailableReason,
    ).toBeNull();
  });

  it('locks the Apps switch where a layer above codex’s config.toml sets the flag', () => {
    expect(
      rowOf('codex_apps', withAppsFeature(true, PROJECT_LAYER))
        .toggleUnavailableReason,
    ).toBe(CODEX_APPS_PROJECT_TOGGLE_REASON);
    expect(
      rowOf('codex_apps', withAppsFeature(true, MANAGED_LAYER))
        .toggleUnavailableReason,
    ).toBe(CODEX_APPS_LOCKED_TOGGLE_REASON);
  });

  it('says why any other built-in server has neither a switch nor a sign-in', () => {
    const row = codexMcpRow(
      readCodexMcpServerStatus(status({ name: 'other_builtin' }))!,
      null,
      readCodexAppsFeature(CONFIG_RESULT),
    );
    expect(row).toMatchObject({
      toggleUnavailableReason: CODEX_BUILTIN_TOGGLE_REASON,
      signInUnavailableReason: CODEX_BUILTIN_SIGN_IN_REASON,
    });
  });

  it('names the plugin a server comes with and refuses its switch', () => {
    const row = rowOf('code-review');
    expect(row.plugin).toBe('code-review@openai-bundled');
    expect(row.status).toBe('disabled');
    expect(row.toggleUnavailableReason).toContain('code-review@openai-bundled');
    // A plugin's server is one `codex mcp login` can find.
    expect(row).not.toHaveProperty('signInUnavailableReason');
  });

  it('refuses the switch for a project-defined server', () => {
    expect(rowOf('local')).toMatchObject({
      status: 'failed',
      detail: 'boom',
      toggleUnavailableReason: CODEX_PROJECT_TOGGLE_REASON,
    });
  });

  it('reports no tool count for a server that is not connected', () => {
    expect(rowOf('playwright-2').toolCount).toBeNull();
    expect(rowOf('linear')).toMatchObject({
      status: 'needs_auth',
      toolCount: null,
    });
  });

  it('never carries a server’s environment into a row', () => {
    expect(
      JSON.stringify(PAGE.map((s) => rowOf(s.name as string))),
    ).not.toContain('must-never-surface');
  });
});

describe('a member’s per-turn switch (codexTurnMcpOverrides / codexTurnToggleReason)', () => {
  it('switches a config server off by its own key, Apps by the feature flag, and nothing else', () => {
    expect(
      codexTurnMcpOverrides(CONFIG_RESULT, [
        'playwright',
        'local',
        'codex_apps',
        'cua_repl',
        'playwright',
      ]),
    ).toEqual({
      config: {
        'mcp_servers.playwright.enabled': false,
        // A project-layer definition takes the same key.
        'mcp_servers.local.enabled': false,
        'features.apps': false,
      },
      // A plugin's server is not in config.toml: an `enabled` override for it
      // would fail the whole thread, so it is left alone.
      unreachable: ['cua_repl'],
    });
  });

  it('never writes a key for a name codex cannot address as one config key', () => {
    const result = {
      config: { mcp_servers: { 'a.b': { command: 'x' } } },
      origins: { 'mcp_servers.a.b.command': USER_LAYER },
    };
    expect(codexTurnMcpOverrides(result, ['a.b'])).toEqual({
      config: {},
      unreachable: ['a.b'],
    });
  });

  it('answers each listing row with the same decision', () => {
    const config = readCodexMcpConfig(CONFIG_RESULT);
    expect(
      codexTurnToggleReason('playwright', null, config.get('playwright')!),
    ).toBeNull();
    expect(codexTurnToggleReason('codex_apps', null, null)).toBeNull();
    expect(
      codexTurnToggleReason(
        'cua_repl',
        'unified-computer-use@openai-bundled',
        null,
      ),
    ).toContain('unified-computer-use@openai-bundled');
    expect(codexTurnToggleReason('other_builtin', null, null)).toContain(
      'built into Codex',
    );
  });

  it('puts that answer on the listing row', () => {
    const row = codexMcpRow(
      readCodexMcpServerStatus(
        status({
          name: 'cua_repl',
          pluginId: 'unified-computer-use@openai-bundled',
        }),
      )!,
      null,
      readCodexAppsFeature(null),
    );
    expect(row.turnToggleUnavailableReason).toContain('whole plugin');
  });
});

describe('codexMcpToggleTarget', () => {
  it('writes a user-defined server’s own enabled key', () => {
    expect(codexMcpToggleTarget(CONFIG_RESULT, 'playwright')).toEqual({
      ok: true,
      keyPath: 'mcp_servers.playwright.enabled',
    });
  });

  it('writes features.apps for the built-in Apps server, never an mcp_servers table', () => {
    expect(codexMcpToggleTarget(CONFIG_RESULT, 'codex_apps')).toEqual({
      ok: true,
      keyPath: 'features.apps',
    });
    expect(codexMcpToggleTarget(withAppsFeature(false), 'codex_apps')).toEqual({
      ok: true,
      keyPath: 'features.apps',
    });
  });

  it('refuses the Apps switch where a layer above codex’s config.toml sets the flag', () => {
    const project = codexMcpToggleTarget(
      withAppsFeature(false, PROJECT_LAYER),
      'codex_apps',
    );
    expect(project.ok === false && project.reason).toContain(
      CODEX_APPS_PROJECT_TOGGLE_REASON,
    );
    const profile = codexMcpToggleTarget(
      withAppsFeature(false, PROFILE_LAYER),
      'codex_apps',
    );
    expect(profile.ok === false && profile.reason).toContain(
      CODEX_APPS_LOCKED_TOGGLE_REASON,
    );
  });

  it('refuses a project server and a name the config does not define', () => {
    const local = codexMcpToggleTarget(CONFIG_RESULT, 'local');
    expect(local.ok === false && local.reason).toContain(
      CODEX_PROJECT_TOGGLE_REASON,
    );
    const unknown = codexMcpToggleTarget(CONFIG_RESULT, 'other_builtin');
    expect(unknown.ok === false && unknown.reason).toContain(
      'is not defined in Codex',
    );
  });
});

describe('CodexMcpListing', () => {
  /** Feed the dialogue as runCommand would: frames out, accumulated stdout in. */
  function drive(
    listing: CodexMcpListing,
    replies: (sent: Record<string, unknown>[]) => string[],
  ): { sent: Record<string, unknown>[]; stdout: string } {
    const sent = listing
      .frames()
      .map((frame) => JSON.parse(frame) as Record<string, unknown>);
    let stdout = '';
    for (let round = 0; round < 20 && !listing.settled(stdout); round += 1) {
      const chunk = replies(sent).join('');
      if (chunk === '') {
        break;
      }
      stdout += chunk;
      for (const frame of listing.converse(stdout)) {
        sent.push(JSON.parse(frame) as Record<string, unknown>);
      }
    }
    return { sent, stdout };
  }

  /** A server that answers each request once, by id. */
  function server(
    pages: unknown[][],
    configResult: unknown = CONFIG_RESULT,
  ): (sent: Record<string, unknown>[]) => string[] {
    const answered = new Set<unknown>();
    return (sent) => {
      const out: string[] = [];
      for (const frame of sent) {
        if (frame.id === undefined || answered.has(frame.id)) {
          continue;
        }
        answered.add(frame.id);
        switch (frame.method) {
          case 'initialize':
            out.push(line({ id: frame.id, result: {} }));
            break;
          case 'config/read':
            out.push(line({ id: frame.id, result: configResult }));
            break;
          case 'thread/start':
            out.push(line({ id: frame.id, result: { thread: { id: 'T1' } } }));
            break;
          case 'mcpServerStatus/list': {
            const params = frame.params as Record<string, unknown>;
            const page =
              params.cursor === undefined ? 0 : Number(params.cursor);
            const next = page + 1 < pages.length ? String(page + 1) : null;
            out.push(
              line({
                id: frame.id,
                result: { data: pages[page], nextCursor: next },
              }),
            );
            break;
          }
          default:
            break;
        }
      }
      return out;
    };
  }

  it('opens an EPHEMERAL thread in the folder and asks about that thread', () => {
    const listing = new CodexMcpListing('1.0.0', '/repo');
    const { sent, stdout } = drive(listing, server([PAGE]));
    const start = sent.find((frame) => frame.method === 'thread/start');
    expect(start?.params).toEqual({ cwd: '/repo', ephemeral: true });
    const ask = sent.find((frame) => frame.method === 'mcpServerStatus/list');
    expect(ask?.params).toMatchObject({
      threadId: 'T1',
      detail: 'toolsAndAuthOnly',
    });
    const outcome = listing.outcome(stdout);
    expect(outcome.ok && outcome.servers.map((row) => row.name)).toEqual([
      'codex_apps',
      'code-review',
      'playwright',
      'playwright-2',
      'linear',
      'local',
    ]);
  });

  describe('the Apps server switched off', () => {
    const withoutApps = PAGE.filter((entry) => entry.name !== 'codex_apps');

    it('keeps a switched-off row codex no longer lists, so it can be switched back on', () => {
      const listing = new CodexMcpListing('1.0.0', '/repo');
      const { stdout } = drive(
        listing,
        server([withoutApps], withAppsFeature(false)),
      );
      const outcome = listing.outcome(stdout);
      const apps = outcome.ok
        ? outcome.servers.find((row) => row.name === 'codex_apps')
        : undefined;
      expect(apps).toMatchObject({
        status: 'disabled',
        toolCount: null,
        target: null,
        transport: null,
        plugin: null,
        toggleUnavailableReason: null,
        turnToggleUnavailableReason: null,
        signInUnavailableReason: CODEX_BUILTIN_SIGN_IN_REASON,
      });
    });

    it('locks that row where a layer above codex’s config.toml switched it off', () => {
      const listing = new CodexMcpListing('1.0.0', '/repo');
      const { stdout } = drive(
        listing,
        server([withoutApps], withAppsFeature(false, PROJECT_LAYER)),
      );
      const outcome = listing.outcome(stdout);
      expect(
        outcome.ok &&
          outcome.servers.find((row) => row.name === 'codex_apps')
            ?.toggleUnavailableReason,
      ).toBe(CODEX_APPS_PROJECT_TOGGLE_REASON);
    });

    it('never doubles a codex_apps row codex lists or the config defines', () => {
      const listed = new CodexMcpListing('1.0.0', '/repo');
      const listedRead = drive(listed, server([PAGE], withAppsFeature(false)));
      const listedOutcome = listed.outcome(listedRead.stdout);
      const listedRows = listedOutcome.ok
        ? listedOutcome.servers.filter((row) => row.name === 'codex_apps')
        : [];
      expect(listedRows).toHaveLength(1);
      expect(listedRows[0]?.status).toBe('connected');

      const definedConfig = withAppsFeature(false);
      definedConfig.config = {
        ...(definedConfig.config as Record<string, unknown>),
        mcp_servers: {
          ...CONFIG_RESULT.config.mcp_servers,
          codex_apps: { url: 'https://example.test/mcp' },
        },
      };
      const defined = new CodexMcpListing('1.0.0', '/repo');
      const definedRead = drive(defined, server([withoutApps], definedConfig));
      const definedOutcome = defined.outcome(definedRead.stdout);
      expect(
        definedOutcome.ok && definedOutcome.servers.map((row) => row.name),
      ).not.toContain('codex_apps');
    });

    it('adds no row while the flag is on or unset', () => {
      for (const config of [CONFIG_RESULT, withAppsFeature(true)]) {
        const listing = new CodexMcpListing('1.0.0', '/repo');
        const { stdout } = drive(listing, server([withoutApps], config));
        const outcome = listing.outcome(stdout);
        expect(
          outcome.ok && outcome.servers.map((row) => row.name),
        ).not.toContain('codex_apps');
      }
    });

    it('adds it to a health read of that server only', () => {
      const apps = new CodexMcpListing('1.0.0', '/repo', 'codex_apps');
      const appsRead = drive(apps, server([[]], withAppsFeature(false)));
      const appsOutcome = apps.outcome(appsRead.stdout);
      expect(
        appsOutcome.ok && appsOutcome.servers.map((row) => row.name),
      ).toEqual(['codex_apps']);
      const other = new CodexMcpListing('1.0.0', '/repo', 'playwright');
      const otherRead = drive(
        other,
        server([[PAGE[2]]], withAppsFeature(false)),
      );
      const otherOutcome = other.outcome(otherRead.stdout);
      expect(
        otherOutcome.ok && otherOutcome.servers.map((row) => row.name),
      ).toEqual(['playwright']);
    });
  });

  it('follows the cursor across pages', () => {
    const listing = new CodexMcpListing('1.0.0', '/repo');
    const { sent, stdout } = drive(
      listing,
      server([PAGE.slice(0, 2), PAGE.slice(2)]),
    );
    expect(
      sent.filter((frame) => frame.method === 'mcpServerStatus/list'),
    ).toHaveLength(2);
    const outcome = listing.outcome(stdout);
    expect(outcome.ok && outcome.servers).toHaveLength(PAGE.length);
  });

  it('stops following pages at the cap', () => {
    const pages = Array.from({ length: CODEX_MCP_STATUS_MAX_PAGES + 3 }, () => [
      PAGE[0],
    ]);
    const listing = new CodexMcpListing('1.0.0', '/repo');
    const { sent } = drive(listing, server(pages));
    expect(
      sent.filter((frame) => frame.method === 'mcpServerStatus/list'),
    ).toHaveLength(CODEX_MCP_STATUS_MAX_PAGES);
  });

  it('narrows the ask to one server for a health read', () => {
    const listing = new CodexMcpListing('1.0.0', '/repo', 'playwright');
    const { sent } = drive(listing, server([[PAGE[2]]]));
    expect(
      sent.find((frame) => frame.method === 'mcpServerStatus/list')?.params,
    ).toMatchObject({ serverName: 'playwright' });
  });

  it('does not settle on a reply split mid-line', () => {
    const listing = new CodexMcpListing('1.0.0', '/repo');
    const start = line({ id: 3, result: { thread: { id: 'T1' } } });
    expect(listing.converse(start.slice(0, 10))).toEqual([]);
    expect(listing.converse(start)).toHaveLength(1);
  });

  it('reports a refused thread as the reason, not as no servers', () => {
    const listing = new CodexMcpListing('1.0.0', '/repo');
    const stdout =
      line({ id: 2, result: CONFIG_RESULT }) +
      line({ id: 3, error: { code: -32600, message: 'not trusted' } });
    expect(listing.settled(stdout)).toBe(true);
    expect(listing.outcome(stdout)).toEqual({
      ok: false,
      reason: 'Codex could not open a thread to list from: not trusted',
    });
  });

  it('reports a refused handshake as the reason, naming Codex', () => {
    const listing = new CodexMcpListing('1.0.0', '/repo');
    const stdout = line({ id: 1, error: { code: -32600, message: 'too old' } });
    expect(listing.settled(stdout)).toBe(true);
    expect(listing.outcome(stdout)).toEqual({
      ok: false,
      reason: 'Codex refused the handshake: too old',
    });
  });

  it('reports a thread that came back without an id as the reason, naming Codex', () => {
    const listing = new CodexMcpListing('1.0.0', '/repo');
    const stdout =
      line({ id: 2, result: CONFIG_RESULT }) +
      line({ id: 3, result: { thread: {} } });
    expect(listing.settled(stdout)).toBe(true);
    expect(listing.outcome(stdout)).toEqual({
      ok: false,
      reason: 'Codex opened a thread without naming it',
    });
  });

  it('reports a refused page of the listing as the reason, naming Codex', () => {
    const listing = new CodexMcpListing('1.0.0', '/repo');
    const stdout =
      line({ id: 2, result: CONFIG_RESULT }) +
      line({ id: 3, result: { thread: { id: 'T1' } } }) +
      line({ id: 4, error: { code: -32603, message: 'store unavailable' } });
    expect(listing.settled(stdout)).toBe(true);
    expect(listing.outcome(stdout)).toEqual({
      ok: false,
      reason: 'Codex could not list its MCP servers: store unavailable',
    });
  });

  describe('servers still starting', () => {
    const opened =
      line({ id: 2, result: CONFIG_RESULT }) +
      line({ id: 3, result: { thread: { id: 'T1' } } });
    const startingPage = (id: number) =>
      line({
        id,
        result: {
          data: [status({ name: 'codex_apps', runtimeStatus: 'starting' })],
          nextCursor: null,
        },
      });
    const readyPage = (id: number) =>
      line({
        id,
        result: {
          data: [status({ name: 'codex_apps', runtimeStatus: 'connected' })],
          nextCursor: null,
        },
      });
    const started = (state: string) =>
      line({
        method: 'mcpServer/startupStatus/updated',
        params: {
          threadId: 'T1',
          name: 'codex_apps',
          status: state,
          error: null,
        },
      });

    it('asks again once codex says the server finished starting', () => {
      const listing = new CodexMcpListing('1.0.0', '/repo');
      let stdout = opened;
      expect(listing.converse(stdout)).toHaveLength(1);
      stdout += startingPage(4);
      // Still starting: nothing to settle on, nothing to ask yet.
      expect(listing.converse(stdout)).toEqual([]);
      expect(listing.settled(stdout)).toBe(false);
      stdout += started('ready');
      const again = listing.converse(stdout);
      expect(again).toHaveLength(1);
      expect(JSON.parse(again[0]!)).toMatchObject({
        id: 5,
        method: 'mcpServerStatus/list',
      });
      stdout += readyPage(5);
      expect(listing.settled(stdout)).toBe(true);
      const outcome = listing.outcome(stdout);
      expect(outcome.ok && outcome.servers[0]?.status).toBe('connected');
    });

    it('asks again at once when codex said so before the listing came back', () => {
      const listing = new CodexMcpListing('1.0.0', '/repo');
      let stdout = opened;
      listing.converse(stdout);
      stdout += started('ready') + startingPage(4);
      expect(listing.converse(stdout)).toHaveLength(1);
    });

    it('serves the listing it has when the read ends while it waits', () => {
      const listing = new CodexMcpListing('1.0.0', '/repo');
      const stdout = opened + startingPage(4);
      listing.converse(stdout);
      const outcome = listing.outcome(null);
      expect(outcome.ok && outcome.servers[0]?.status).toBe('loading');
    });

    it('stops asking again after its bound and serves what it has', () => {
      const listing = new CodexMcpListing('1.0.0', '/repo');
      let stdout = opened;
      listing.converse(stdout);
      let id = 4;
      for (let round = 0; round < 10 && !listing.settled(stdout); round += 1) {
        stdout += startingPage(id) + started('ready');
        id += 1;
        listing.converse(stdout);
      }
      expect(listing.settled(stdout)).toBe(true);
      // The first ask plus CODEX_MCP_STATUS_MAX_RELISTS (3) re-asks.
      expect(id).toBe(8);
    });
  });

  it('reports a read that never ended as a failure', () => {
    expect(new CodexMcpListing('1.0.0', '/repo').outcome(null).ok).toBe(false);
  });

  it('still lists when config/read is refused, with every row unplaced', () => {
    const listing = new CodexMcpListing('1.0.0', '/repo');
    const stdout =
      line({ id: 2, error: { code: -1, message: 'no' } }) +
      line({ id: 3, result: { thread: { id: 'T1' } } });
    const ask = listing.converse(stdout);
    expect(ask).toHaveLength(1);
    const full =
      stdout + line({ id: 4, result: { data: [PAGE[2]], nextCursor: null } });
    expect(listing.settled(full)).toBe(true);
    const outcome = listing.outcome(full);
    expect(outcome.ok && outcome.servers[0]?.toggleUnavailableReason).toBe(
      CODEX_BUILTIN_TOGGLE_REASON,
    );
  });
});

describe('readCodexMcpLayerSources', () => {
  const layers = [
    {
      name: { type: 'user', file: '/home/u/.codex/config.toml', profile: null },
      config: {
        mcp_servers: {
          playwright: { command: 'npx', args: ['@playwright/mcp@latest'] },
        },
      },
    },
    {
      name: { type: 'project', dotCodexFolder: '/repo/.codex' },
      config: {
        mcp_servers: { docs: { url: 'https://docs.example.com/mcp' } },
      },
    },
    {
      name: {
        type: 'user',
        file: '/home/u/.codex/config.toml',
        profile: 'work',
      },
      config: { mcp_servers: { billing: { command: 'billing-mcp' } } },
    },
  ];

  it('reads the user layer as user scope and a project layer as its folder’s', () => {
    expect(readCodexMcpLayerSources({ layers }, '/repo')).toEqual([
      {
        scope: 'user',
        folder: null,
        name: 'playwright',
        definition: { command: 'npx', args: ['@playwright/mcp@latest'] },
        file: '/home/u/.codex/config.toml',
      },
      {
        scope: 'project',
        folder: '/repo',
        name: 'docs',
        definition: { url: 'https://docs.example.com/mcp' },
        file: null,
      },
    ]);
  });

  it('ignores a profile layer', () => {
    expect(
      readCodexMcpLayerSources({ layers }, '/repo').map(
        (source) => source.name,
      ),
    ).not.toContain('billing');
  });
});

describe('readCodexUserMcpLayer', () => {
  const layer = (name: unknown, config: unknown, version = 'sha256:u') => ({
    name,
    version,
    config,
    disabledReason: null,
  });

  it('reads the BASE user layer’s raw table — not a profile layer, not the effective config', () => {
    const result = {
      config: { mcp_servers: { a: { command: 'x', enabled: true } } },
      layers: [
        layer(
          { type: 'user', file: '/h/.codex/profiles/p.toml', profile: 'p' },
          { mcp_servers: { fromProfile: { command: 'p' } } },
          'sha256:profile',
        ),
        layer(
          { type: 'user', file: '/h/.codex/config.toml', profile: null },
          { model: 'm', mcp_servers: { a: { command: 'x' } } },
        ),
        layer({ type: 'system', file: '/etc/codex/config.toml' }, {}),
      ],
    };
    expect(readCodexUserMcpLayer(result)).toEqual({
      ok: true,
      servers: { a: { command: 'x' } },
      version: 'sha256:u',
      file: '/h/.codex/config.toml',
    });
  });

  it('reads a user layer with no table as an empty one — a fresh home', () => {
    expect(
      readCodexUserMcpLayer({
        layers: [
          layer({ type: 'user', file: '/h/config.toml', profile: null }, {}),
        ],
      }),
    ).toMatchObject({ ok: true, servers: {} });
  });

  it('refuses what a whole-table save could not write back', () => {
    expect(readCodexUserMcpLayer({ layers: [] })).toMatchObject({ ok: false });
    expect(
      readCodexUserMcpLayer({
        layers: [
          layer(
            { type: 'user', file: '/f', profile: null },
            { mcp_servers: { a: 'x' } },
          ),
        ],
      }),
    ).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/mcp_servers\.a/),
    });
  });
});
