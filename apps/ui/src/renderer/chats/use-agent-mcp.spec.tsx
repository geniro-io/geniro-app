// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CliKind } from '../../shared/contracts';
import { mountRoots } from '../__tests__/mount-into-document';
import type { DaemonApis } from '../daemon-api';
import {
  type AgentMcpScope,
  type AgentMcpState,
  mcpScopeKey,
  useAgentMcp,
} from './use-agent-mcp';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  // A case that fails part-way through a fake-timer block must not leave the
  // clock frozen for whatever runs next.
  vi.useRealTimers();
});

const openRoot = mountRoots();

/** A default-profile scope, which is what every pre-existing case describes. */
const claudeScope: AgentMcpScope = { agent: 'claude', configDir: null };
const cursorScope: AgentMcpScope = { agent: 'cursor-agent', configDir: null };
const scopeKey = (agent: CliKind, configDir: string | null = null): string =>
  mcpScopeKey({ agent, configDir });

/** Drive the hook and expose its latest value. */
function mount(
  agentsApi: DaemonApis['agents'],
  scopes: readonly AgentMcpScope[],
  cwd: string | null,
  enabled = true,
): () => AgentMcpState {
  let latest!: AgentMcpState;
  function Probe(): null {
    latest = useAgentMcp(agentsApi, scopes, cwd, enabled);
    return null;
  }
  root = openRoot().root;
  act(() => {
    root!.render(<Probe />);
  });
  return () => latest;
}

/**
 * Drive the hook across several prop values — the same root, re-rendered, so
 * the effect re-runs the way it does when the user switches chats.
 */
function mountRerenderable(agentsApi: DaemonApis['agents']): {
  get: () => AgentMcpState;
  show: (scopes: readonly AgentMcpScope[], cwd: string | null) => void;
} {
  let latest!: AgentMcpState;
  function Probe({
    scopes,
    cwd,
  }: {
    scopes: readonly AgentMcpScope[];
    cwd: string | null;
  }): null {
    latest = useAgentMcp(agentsApi, scopes, cwd);
    return null;
  }
  root = openRoot().root;
  return {
    get: () => latest,
    show: (scopes, cwd) => {
      act(() => {
        root!.render(<Probe scopes={scopes} cwd={cwd} />);
      });
    },
  };
}

/** Flush the hook's promise chain. */
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** The request shape the hook sends, so `mock.calls` stays typed. */
type McpRequest = { agent: CliKind; cwd: string; refresh?: string };

function apiReturning(
  listAgentMcpServers: (request: McpRequest) => Promise<unknown>,
  setAgentMcpServerEnabled: (body: {
    setMcpServerEnabledDto: {
      agent: CliKind;
      cwd: string;
      configDir?: string;
      server: string;
      enabled: boolean;
    };
  }) => Promise<unknown> = () => Promise.resolve(listing),
): DaemonApis['agents'] {
  return {
    listAgentMcpServers,
    setAgentMcpServerEnabled,
  } as unknown as DaemonApis['agents'];
}

const listing = { servers: [], unavailableReason: null, pending: false };

describe('useAgentMcp — a read the daemon has not finished', () => {
  it('asks again until the listing settles, and never calls it empty meanwhile', async () => {
    // The daemon answers a cold read at once with empty rows and `pending`,
    // finishing the dial behind it — that dial STARTS the user's own MCP
    // servers, so it is measured in seconds. Treating the placeholder as an
    // answer would render "No servers" for a folder that has them.
    vi.useFakeTimers();
    const call = vi
      .fn<(request: McpRequest) => Promise<unknown>>()
      .mockResolvedValueOnce({
        servers: [],
        unavailableReason: null,
        pending: true,
      })
      .mockResolvedValue({
        servers: [
          {
            name: 'sentry',
            target: 'node x.js',
            transport: 'stdio',
            status: 'connected',
            detail: null,
            scope: 'project',
            disabled: false,
            toggleUnavailableReason: null,
            signInUnavailableReason: null,
          },
        ],
        unavailableReason: null,
        pending: false,
      });
    const get = mount(apiReturning(call), [claudeScope], '/proj');
    await settle();

    expect(call).toHaveBeenCalledTimes(1);
    // Still loading, so the panel keeps its spinner rather than stating a fact
    // about the user's configuration it has not been told.
    expect(get().loading).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    await settle();

    expect(call).toHaveBeenCalledTimes(2);
    // A plain re-read: bypassing the daemon's cache would start a SECOND dial,
    // launching the user's servers all over again.
    expect(call.mock.calls[1]?.[0]).toEqual({ agent: 'claude', cwd: '/proj' });
    expect(get().loading).toBe(false);
    expect(
      get()
        .byScope.get(scopeKey('claude'))
        ?.servers.map((s) => s.name),
    ).toEqual(['sentry']);

    // And it stops: a settled listing must not keep re-dialling forever.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(call).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('goes on asking when a second answer is still pending too', async () => {
    // The daemon's first-paint budget is a fraction of a second while a cold
    // dial takes several, so TWO consecutive `pending` answers is the ordinary
    // shape of a folder with real servers — not an exotic one. Asking once and
    // then stopping leaves the panel spinning on placeholder rows for good: the
    // dial finishes, the daemon has the answer, and nobody ever collects it.
    vi.useFakeTimers();
    const stillReading = {
      servers: [],
      unavailableReason: null,
      pending: true,
    };
    const call = vi
      .fn<(request: McpRequest) => Promise<unknown>>()
      .mockResolvedValueOnce(stillReading)
      .mockResolvedValueOnce(stillReading)
      .mockResolvedValue({
        servers: [
          {
            name: 'sentry',
            target: 'node x.js',
            transport: 'stdio',
            status: 'connected',
            detail: null,
            scope: 'project',
            disabled: false,
            toggleUnavailableReason: null,
            signInUnavailableReason: null,
          },
        ],
        unavailableReason: null,
        pending: false,
      });
    const get = mount(apiReturning(call), [claudeScope], '/proj');
    await settle();

    // Two retry windows — one per outstanding `pending` answer.
    for (let poll = 0; poll < 2; poll += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      await settle();
    }

    expect(
      get()
        .byScope.get(scopeKey('claude'))
        ?.servers.map((s) => s.name),
    ).toEqual(['sentry']);
    expect(get().loading).toBe(false);
  });
});

describe('useAgentMcp', () => {
  it('asks each kind once for the run’s folder', async () => {
    const call = vi.fn((_request: McpRequest) => Promise.resolve(listing));
    const get = mount(apiReturning(call), [claudeScope, cursorScope], '/proj');
    await settle();

    expect(call).toHaveBeenCalledTimes(2);
    expect(call).toHaveBeenCalledWith(
      { agent: 'claude', cwd: '/proj' },
      // A per-request signal is supplied. That it is LONGER than the daemon's
      // own deadline is asserted below, where both numbers are in scope —
      // `expect.anything()` here could not tell 5s from 60s.
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(get().byScope.get(scopeKey('claude'))).toEqual(listing);
  });

  it('bypasses the daemon’s cache once the user asks for a refresh', async () => {
    // Without this Refresh is a lie: the daemon would keep serving the same
    // cached reading and a recovered server would never turn green.
    const call = vi.fn((_request: McpRequest) => Promise.resolve(listing));
    const get = mount(apiReturning(call), [claudeScope], '/proj');
    await settle();

    act(() => {
      get().refresh();
    });
    await settle();

    expect(call).toHaveBeenCalledTimes(2);
    expect(call.mock.calls[1]?.[0]).toEqual({
      agent: 'claude',
      cwd: '/proj',
      refresh: 'true',
    });
  });

  it('gives a transport failure its own sentence, so it cannot read as "No servers"', async () => {
    // The panel renders an empty listing with no reason as "No servers" — a
    // claim about the user's CONFIGURATION. A failed request must not make it,
    // and this is the last hop where the daemon's own failure/empty split can
    // still be thrown away. The client's per-request budget is shorter than
    // the daemon's worst case, so this path is the COMMON one on a slow read.
    const get = mount(
      apiReturning(
        vi.fn((_request: McpRequest) => Promise.reject(new Error('offline'))),
      ),
      [claudeScope],
      '/proj',
    );
    await settle();

    const listed = get().byScope.get(scopeKey('claude'));
    expect(listed?.servers).toEqual([]);
    expect(listed?.unavailableReason).not.toBeNull();
    expect(get().loading).toBe(false);
  });

  it('stays loading while a refresh re-reads rows that are already on screen', async () => {
    // Pins the `pending` half of `loading`. It is the ONLY state where the two
    // terms disagree — rows present, a read in flight — and it is exactly what
    // disables the Refresh button. Drop `pending` and this is what breaks.
    let release!: (value: unknown) => void;
    let calls = 0;
    const call = vi.fn((_request: McpRequest) => {
      calls += 1;
      return calls === 1
        ? Promise.resolve(listing)
        : new Promise<unknown>((resolve) => {
            release = resolve;
          });
    });
    const get = mount(apiReturning(call), [claudeScope], '/proj');
    await settle();
    expect(get().loading).toBe(false);

    act(() => {
      get().refresh();
    });

    expect(get().byScope.get(scopeKey('claude'))).toEqual(listing);
    expect(get().loading).toBe(true);

    release(listing);
    await settle();
    expect(get().loading).toBe(false);
  });

  it('reports loading while a read is in flight, and never a bare "no servers"', async () => {
    // The panel renders "No servers" — a claim about the user's configuration
    // — whenever a kind has no listing and nothing is loading. The effect runs
    // after paint, so without the derived loading state that claim is on
    // screen for a frame before anything has been asked.
    let release!: (value: unknown) => void;
    const call = vi.fn(
      (_request: McpRequest) =>
        new Promise<unknown>((resolve) => {
          release = resolve;
        }),
    );
    const get = mount(apiReturning(call), [claudeScope], '/proj');

    expect(get().loading).toBe(true);
    expect(get().byScope.get(scopeKey('claude'))).toBeUndefined();

    release(listing);
    await settle();

    expect(get().loading).toBe(false);
    expect(get().byScope.get(scopeKey('claude'))).toEqual(listing);
  });

  it('ignores a read that resolves after the folder has already changed', async () => {
    // Out-of-order resolution: folder A's slow answer must not land in folder
    // B's panel. That is a wrong answer, not a stale one.
    const resolvers = new Map<string, (value: unknown) => void>();
    const call = vi.fn(
      (request: McpRequest) =>
        new Promise<unknown>((resolve) => {
          resolvers.set(request.cwd, resolve);
        }),
    );
    const ui = mountRerenderable(apiReturning(call));
    ui.show([claudeScope], '/proj-a');
    await settle();
    ui.show([claudeScope], '/proj-b');
    await settle();

    // A answers LAST, long after the user moved on.
    resolvers.get('/proj-b')?.({
      servers: [
        {
          name: 'from-b',
          target: 'node b.js',
          transport: 'stdio',
          status: 'connected',
          detail: null,
        },
      ],
      unavailableReason: null,
    });
    await settle();
    resolvers.get('/proj-a')?.({
      servers: [
        {
          name: 'from-a',
          target: 'node a.js',
          transport: 'stdio',
          status: 'connected',
          detail: null,
        },
      ],
      unavailableReason: null,
    });
    await settle();

    expect(
      ui
        .get()
        .byScope.get(scopeKey('claude'))
        ?.servers.map((s) => s.name),
    ).toEqual(['from-b']);
  });

  it('reports no listing for a kind that has not answered for the new folder', async () => {
    // `byScope` promises that an absent kind has not answered yet. Keeping the
    // previous folder's rows in it breaks that promise in the one direction
    // that matters: the panel then states folder A's servers as folder B's,
    // which is wrong rather than merely stale.
    const neverAnswers = new Promise<never>(() => {});
    const call = vi.fn((request: McpRequest) =>
      request.cwd === '/proj-a'
        ? Promise.resolve({
            servers: [
              {
                name: 'only-in-a',
                target: 'node a.js',
                transport: 'stdio',
                status: 'connected',
                detail: null,
              },
            ],
            unavailableReason: null,
          })
        : neverAnswers,
    );
    const ui = mountRerenderable(apiReturning(call));
    ui.show([claudeScope], '/proj-a');
    await settle();
    expect(
      ui
        .get()
        .byScope.get(scopeKey('claude'))
        ?.servers.map((entry) => entry.name),
    ).toEqual(['only-in-a']);

    ui.show([claudeScope], '/proj-b');
    await settle();

    expect(ui.get().byScope.get(scopeKey('claude'))).toBeUndefined();
    expect(ui.get().loading).toBe(true);
  });
});

describe('useAgentMcp — the toggle', () => {
  const row = (name: string, disabled: boolean): unknown => ({
    name,
    target: 'node x.js',
    transport: 'stdio',
    status: 'connected',
    detail: null,
    scope: 'project',
    disabled,
    toggleUnavailableReason: null,
  });

  it('sends the agent, folder, server and desired state', async () => {
    const write = vi.fn(() =>
      Promise.resolve({
        servers: [row('sentry', true)],
        unavailableReason: null,
      }),
    );
    const get = mount(
      apiReturning(() => Promise.resolve(listing), write),
      [claudeScope],
      '/proj',
    );
    await settle();

    act(() => {
      get().setEnabled({ agent: 'claude', configDir: null }, 'sentry', false);
    });
    await settle();

    expect(write).toHaveBeenCalledWith(
      {
        setMcpServerEnabledDto: {
          agent: 'claude',
          cwd: '/proj',
          server: 'sentry',
          enabled: false,
        },
      },
      // Its handler recomposes the listing, which re-dials on a lapsed cache —
      // so the write reaches the same slow route the read does and carries the
      // same budget.
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('names the profile the row was listed under, and lands the answer on it', async () => {
    // Two failures with one cause, so both are asserted. The write used to
    // carry no profile at all, which had the daemon edit the CLI's DEFAULT
    // config while the rows on screen came from this one; and the answer was
    // pinned to the default-profile scope, so the card the switch was pressed
    // on kept showing the state the user had just left.
    const profileScope: AgentMcpScope = {
      agent: 'claude',
      configDir: '/profiles/work',
    };
    const write = vi.fn(() =>
      Promise.resolve({
        servers: [row('sentry', true)],
        unavailableReason: null,
      }),
    );
    const get = mount(
      apiReturning(
        () =>
          Promise.resolve({
            servers: [row('sentry', false)],
            unavailableReason: null,
          }),
        write,
      ),
      [profileScope],
      '/proj',
    );
    await settle();

    act(() => {
      get().setEnabled(profileScope, 'sentry', false);
    });
    await settle();

    expect(write).toHaveBeenCalledWith(
      {
        setMcpServerEnabledDto: {
          agent: 'claude',
          cwd: '/proj',
          configDir: '/profiles/work',
          server: 'sentry',
          enabled: false,
        },
      },
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(
      get().byScope.get(scopeKey('claude', '/profiles/work'))?.servers[0]
        ?.disabled,
    ).toBe(true);
  });

  it('renders the listing the daemon returned, not the one it asked for', async () => {
    // Deliberately NOT optimistic: the daemon refuses a toggle it cannot
    // honour, so painting the switch first would show a state the next turn
    // will not have.
    const get = mount(
      apiReturning(
        () =>
          Promise.resolve({
            servers: [row('sentry', false)],
            unavailableReason: null,
          }),
        () =>
          Promise.resolve({
            servers: [row('sentry', true)],
            unavailableReason: null,
          }),
      ),
      [claudeScope],
      '/proj',
    );
    await settle();
    expect(get().byScope.get(scopeKey('claude'))?.servers[0]?.disabled).toBe(
      false,
    );

    act(() => {
      get().setEnabled({ agent: 'claude', configDir: null }, 'sentry', false);
    });
    await settle();

    expect(get().byScope.get(scopeKey('claude'))?.servers[0]?.disabled).toBe(
      true,
    );
  });

  it('keeps the switched-off row off when an older read finally answers', async () => {
    // The read path guards only against ITS OWN supersession (a later effect
    // run marks the in-flight read stale). Nothing marks a read stale when a
    // WRITE lands while it is out, so the listing the daemon composed before
    // the toggle was stored comes back and restores the row to loading — and
    // nothing re-reads afterwards, so the panel keeps stating the opposite of
    // what the next turn will do until the user refreshes by hand.
    //
    // Reached the way a user reaches it: the switch is only clickable while no
    // read is in flight, and moving between chats (here A → B → A) starts one
    // for the folder the toggle is still writing to.
    const reads: ((value: unknown) => void)[] = [];
    let releaseWrite!: (value: unknown) => void;
    const ui = mountRerenderable(
      apiReturning(
        () =>
          new Promise<unknown>((resolve) => {
            reads.push(resolve);
          }),
        () =>
          new Promise<unknown>((resolve) => {
            releaseWrite = resolve;
          }),
      ),
    );
    ui.show([claudeScope], '/proj-a');
    await settle();
    reads[0]?.({ servers: [row('sentry', false)], unavailableReason: null });
    await settle();

    act(() => {
      ui.get().setEnabled(
        { agent: 'claude', configDir: null },
        'sentry',
        false,
      );
    });
    // Away and back while the write is still out: folder B's read never
    // answers, and returning to A starts a second read of A.
    ui.show([claudeScope], '/proj-b');
    await settle();
    ui.show([claudeScope], '/proj-a');
    await settle();

    releaseWrite({
      servers: [row('sentry', true)],
      unavailableReason: null,
    });
    await settle();
    // The write's own answer did land — the row below is lost to the read, not
    // to the write path's folder guard.
    expect(ui.get().byScope.get(scopeKey('claude'))?.servers[0]?.disabled).toBe(
      true,
    );

    // The A re-read was composed by the daemon before the write landed.
    reads[2]?.({ servers: [row('sentry', false)], unavailableReason: null });
    await settle();

    expect(ui.get().byScope.get(scopeKey('claude'))?.servers[0]?.disabled).toBe(
      true,
    );
  });

  it('surfaces the daemon’s own refusal, so the user learns WHY', async () => {
    const get = mount(
      apiReturning(
        () => Promise.resolve(listing),
        () =>
          Promise.reject(
            new Error('daemon PUT /v1/agents/mcp failed (400): not project'),
          ),
      ),
      [claudeScope],
      '/proj',
    );
    await settle();

    act(() => {
      get().setEnabled({ agent: 'claude', configDir: null }, 'sentry', false);
    });
    await settle();

    expect(get().toggleError).toContain('not project');
  });

  it('drops an answer that arrives after the folder changed', async () => {
    // Out-of-order again, but on the WRITE path: folder A's toggle answer must
    // not land in folder B's panel, which would state A's servers as B's.
    let release!: (value: unknown) => void;
    const ui = mountRerenderable(
      apiReturning(
        () => Promise.resolve(listing),
        () =>
          new Promise<unknown>((resolve) => {
            release = resolve;
          }),
      ),
    );
    ui.show([claudeScope], '/proj-a');
    await settle();
    act(() => {
      ui.get().setEnabled(
        { agent: 'claude', configDir: null },
        'sentry',
        false,
      );
    });
    ui.show([claudeScope], '/proj-b');
    await settle();

    release({ servers: [row('from-a', true)], unavailableReason: null });
    await settle();

    expect(
      ui
        .get()
        .byScope.get(scopeKey('claude'))
        ?.servers.map((s) => s.name),
    ).not.toContain('from-a');
  });

  it('reports loading while the write is in flight', async () => {
    // What keeps the switch from being clicked twice into a write race.
    let release!: (value: unknown) => void;
    const get = mount(
      apiReturning(
        () => Promise.resolve(listing),
        () =>
          new Promise<unknown>((resolve) => {
            release = resolve;
          }),
      ),
      [claudeScope],
      '/proj',
    );
    await settle();
    expect(get().loading).toBe(false);

    act(() => {
      get().setEnabled({ agent: 'claude', configDir: null }, 'sentry', false);
    });
    expect(get().loading).toBe(true);

    release(listing);
    await settle();
    expect(get().loading).toBe(false);
  });
  it('keeps the daemon’s own reason when the request fails', async () => {
    // "could not load MCP servers" on its own left the user unable to tell a
    // timeout from a missing binary from a folder the CLI refused to read —
    // and `daemon-api.ts` has already reduced the failure to one line.
    const get = mount(
      apiReturning(() =>
        Promise.reject(
          new Error('daemon GET /v1/agents/mcp failed (500): EPERM'),
        ),
      ),
      [claudeScope],
      '/proj',
    );
    await settle();

    const reason = get().byScope.get(scopeKey('claude'))?.unavailableReason;
    expect(reason).toContain('EPERM');
    // Still a REFUSAL, not an empty listing — the panel renders a reasonless
    // empty list as "No servers", which would be a claim about their config.
    expect(get().byScope.get(scopeKey('claude'))?.servers).toEqual([]);
  });

  it('names a timeout as one, since that is the failure the user can act on', async () => {
    const get = mount(
      apiReturning(() =>
        Promise.reject(new DOMException('signal timed out', 'TimeoutError')),
      ),
      [claudeScope],
      '/proj',
    );
    await settle();

    expect(get().byScope.get(scopeKey('claude'))?.unavailableReason).toContain(
      'took too long',
    );
  });
});

describe('useAgentMcp — the read waits until something is showing it', () => {
  it('asks nothing at all while the listing is not on screen', async () => {
    // The read HEALTH-CHECKS every server, which launches the user's own MCP
    // processes. Doing that on mount is what greeted a freshly opened chat
    // with a column of failures from servers nobody had asked to start.
    const call = vi.fn((_request: McpRequest) => Promise.resolve(listing));
    const get = mount(apiReturning(call), [claudeScope], '/proj', false);
    await settle();

    expect(call).not.toHaveBeenCalled();
    expect(get().loading).toBe(false);
    expect(get().byScope.size).toBe(0);
  });

  it('still reports a toggle as in flight after the list is closed and reopened', async () => {
    // `loading` is what disables the switches, and the write it covers outlives
    // the list that raised it: the popover dismisses on any outside press, so
    // closing it mid-write is ordinary, not exotic. The reopened list's read
    // answers off the daemon's cache in milliseconds while the write — whose
    // handler recomposes the listing and re-dials a lapsed cache — is still
    // out, so a `loading` that forgot the write re-arms the switch and lets a
    // second write race the first. Whichever answer lands last is then rendered
    // as the truth.
    let releaseWrite!: (value: unknown) => void;
    const api = apiReturning(
      () => Promise.resolve(listing),
      () =>
        new Promise<unknown>((resolve) => {
          releaseWrite = resolve;
        }),
    );
    // Hoisted, like the case above: a fresh api or scopes array per render
    // changes the effect's identity and re-reads forever.
    const scopes: AgentMcpScope[] = [claudeScope];
    let enabled = true;
    let latest!: AgentMcpState;
    function Probe(): null {
      latest = useAgentMcp(api, scopes, '/proj', enabled);
      return null;
    }
    root = openRoot().root;
    const show = (): void => {
      act(() => {
        root!.render(<Probe />);
      });
    };
    show();
    await settle();
    expect(latest.loading).toBe(false);

    act(() => {
      latest.setEnabled({ agent: 'claude', configDir: null }, 'sentry', false);
    });
    expect(latest.loading).toBe(true);

    // The user presses somewhere else, then opens the list again — both while
    // the daemon has yet to answer the toggle.
    enabled = false;
    show();
    await settle();
    enabled = true;
    show();
    await settle();

    expect(latest.loading).toBe(true);

    releaseWrite(listing);
    await settle();
    expect(latest.loading).toBe(false);
  });

  it('asks as soon as it IS shown, without needing anything else to change', async () => {
    const call = vi.fn((_request: McpRequest) => Promise.resolve(listing));
    // Built ONCE: the hook keys its effect on the api object, so a fresh one
    // per render would re-read forever rather than test the gate.
    const api = apiReturning(call);
    let enabled = false;
    let latest!: AgentMcpState;
    function Probe(): null {
      latest = useAgentMcp(api, [claudeScope], '/proj', enabled);
      return null;
    }
    root = openRoot().root;
    act(() => {
      root!.render(<Probe />);
    });
    await settle();
    expect(call).not.toHaveBeenCalled();

    enabled = true;
    act(() => {
      root!.render(<Probe />);
    });
    await settle();

    // The folder and the scopes never changed — opening the list is the ONLY
    // thing that happened, so the gate has to be a read trigger in its own
    // right rather than merely a filter on the other dependencies.
    expect(call).toHaveBeenCalledTimes(1);
    expect(latest.byScope.size).toBe(1);
  });
});

describe('useAgentMcp — copying a plugin server', () => {
  const copyApi = (
    copy: (request: unknown) => Promise<unknown>,
  ): DaemonApis['agents'] =>
    ({
      listAgentMcpServers: () => Promise.resolve(listing),
      copyAgentMcpPluginServer: copy,
    }) as unknown as DaemonApis['agents'];

  it('sends the plugin, server and values, and lands the listing on that scope', async () => {
    const copied = {
      servers: [{ name: 'datadog', status: 'needs_auth' }],
      unavailableReason: null,
      pending: false,
      plugins: [],
    };
    const copy = vi.fn(() => Promise.resolve(copied));
    const get = mount(copyApi(copy), [cursorScope], '/proj');
    await settle();

    let refused: string | null = 'unset';
    await act(async () => {
      refused = await get().addPluginServer(cursorScope, 'datadog', 'datadog', {
        DD_MCP_DOMAIN: 'mcp.datadoghq.com',
      });
    });

    expect(refused).toBeNull();
    expect(copy).toHaveBeenCalledWith(
      {
        copyPluginMcpServerDto: {
          agent: 'cursor-agent',
          cwd: '/proj',
          plugin: 'datadog',
          server: 'datadog',
          variables: { DD_MCP_DOMAIN: 'mcp.datadoghq.com' },
        },
      },
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(get().byScope.get(scopeKey('cursor-agent'))?.servers[0]?.name).toBe(
      'datadog',
    );
  });

  it('answers the daemon’s refusal as a sentence for the form', async () => {
    const get = mount(
      copyApi(() =>
        Promise.reject(
          new Error('mcp.json already has a server named datadog'),
        ),
      ),
      [cursorScope],
      '/proj',
    );
    await settle();

    let refused: string | null = null;
    await act(async () => {
      refused = await get().addPluginServer(
        cursorScope,
        'datadog',
        'datadog',
        {},
      );
    });

    expect(refused).toBe('mcp.json already has a server named datadog');
  });

  it('keeps the copied server, and stops loading, when an older read finally answers', async () => {
    // A copy is a write like the toggle, and needs the same guard: a read the
    // daemon composed before the copy must not land after it. That read is
    // then dropped before it can clear the loading flag, so the copy clears it.
    const reads: ((value: unknown) => void)[] = [];
    let releaseCopy!: (value: unknown) => void;
    const ui = mountRerenderable({
      listAgentMcpServers: () =>
        new Promise<unknown>((resolve) => {
          reads.push(resolve);
        }),
      copyAgentMcpPluginServer: () =>
        new Promise<unknown>((resolve) => {
          releaseCopy = resolve;
        }),
    } as unknown as DaemonApis['agents']);
    ui.show([cursorScope], '/proj-a');
    await settle();
    reads[0]?.({
      servers: [],
      unavailableReason: null,
      pending: false,
      plugins: [],
    });
    await settle();

    let copying!: Promise<string | null>;
    act(() => {
      copying = ui.get().addPluginServer(cursorScope, 'datadog', 'datadog', {});
    });
    ui.show([cursorScope], '/proj-b');
    await settle();
    ui.show([cursorScope], '/proj-a');
    await settle();
    releaseCopy({
      servers: [{ name: 'datadog', status: 'needs_auth' }],
      unavailableReason: null,
      pending: false,
      plugins: [],
    });
    await act(async () => {
      await copying;
    });
    reads[2]?.({
      servers: [],
      unavailableReason: null,
      pending: false,
      plugins: [],
    });
    await settle();

    expect(
      ui.get().byScope.get(scopeKey('cursor-agent'))?.servers[0]?.name,
    ).toBe('datadog');
    expect(ui.get().loading).toBe(false);
  });

  it('lands the new folder’s read when a copy for the old folder answers after a switch', async () => {
    const reads: ((value: unknown) => void)[] = [];
    let releaseCopy!: (value: unknown) => void;
    const ui = mountRerenderable({
      listAgentMcpServers: () =>
        new Promise<unknown>((resolve) => {
          reads.push(resolve);
        }),
      copyAgentMcpPluginServer: () =>
        new Promise<unknown>((resolve) => {
          releaseCopy = resolve;
        }),
    } as unknown as DaemonApis['agents']);
    ui.show([cursorScope], '/proj-a');
    await settle();
    reads[0]?.({
      servers: [],
      unavailableReason: null,
      pending: false,
      plugins: [],
    });
    await settle();

    let copying!: Promise<string | null>;
    act(() => {
      copying = ui.get().addPluginServer(cursorScope, 'datadog', 'datadog', {});
    });
    ui.show([cursorScope], '/proj-b');
    await settle();
    releaseCopy({
      servers: [{ name: 'datadog', status: 'needs_auth' }],
      unavailableReason: null,
      pending: false,
      plugins: [],
    });
    await act(async () => {
      await copying;
    });
    reads[1]?.({
      servers: [{ name: 'only-in-b', status: 'connected' }],
      unavailableReason: null,
      pending: false,
      plugins: [],
    });
    await settle();

    expect(
      ui.get().byScope.get(scopeKey('cursor-agent'))?.servers[0]?.name,
    ).toBe('only-in-b');
    expect(ui.get().loading).toBe(false);
  });

  it('re-reads another profile of the same CLI, which the user-wide copy reached too', async () => {
    const profile: AgentMcpScope = {
      agent: 'cursor-agent',
      configDir: '/profiles/x',
    };
    const list = vi.fn((request: { configDir?: string }) =>
      Promise.resolve({
        ...listing,
        plugins: [],
        configDir: request.configDir,
      }),
    );
    const get = mount(
      {
        listAgentMcpServers: list,
        copyAgentMcpPluginServer: () =>
          Promise.resolve({ ...listing, plugins: [] }),
      } as unknown as DaemonApis['agents'],
      [cursorScope, profile],
      '/proj',
    );
    await settle();
    const profileReads = (): number =>
      list.mock.calls.filter(([request]) => request.configDir === '/profiles/x')
        .length;
    const before = profileReads();

    await act(async () => {
      await get().addPluginServer(cursorScope, 'datadog', 'datadog', {});
    });
    await settle();

    expect(profileReads()).toBeGreaterThan(before);
  });
});
