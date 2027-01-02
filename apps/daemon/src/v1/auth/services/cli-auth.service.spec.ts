import { execFileSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  AgentMcpServerStatus,
  AgentSpawnInfo,
} from '../../agents/adapters/adapter.types';
import { AccountChanges } from '../../agents/services/account-changes.service';
import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentMcpService } from '../../agents/services/agent-mcp.service';
import { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import { CacheResetService } from '../../agents/services/cache-reset.service';
import type { ContextWindowsService } from '../../agents/services/context-windows.service';
import type { EffortsService } from '../../agents/services/efforts.service';
import type { ModelParametersService } from '../../agents/services/model-parameters.service';
import { ModelVocabularyStore } from '../../agents/services/model-vocabulary.store';
import type { ModelsService } from '../../agents/services/models.service';
import type { SavedLoginService } from '../../agents/services/saved-login.service';
import type { SkillsService } from '../../agents/services/skills.service';
import { ensureFolderlessDir } from '../../agents/utils/folderless-dir';
import { AgentKind } from '../../runs/runs.types';
import {
  LOGIN_OUTPUT_TAIL_CHARS,
  LOGIN_TIMEOUT_MS,
  type LoginSession,
  SETTLED_LOGIN_RETENTION_MS,
  URL_WAIT_MS,
} from '../auth.types';
import { CliAuthService } from './cli-auth.service';

/**
 * A login child with the two streams the service reads and the stdin it writes.
 *
 * Local to this spec rather than in `__tests__/`: the shared `fake-child` doubles
 * model a TURN, and this one models a process whose stdout the service watches
 * while it stays alive — a shape no other spec needs.
 */
function fakeChild() {
  const stdout = new EventEmitter();
  const stderr = new EventEmitter();
  const writes: string[] = [];
  const child = {
    stdout,
    stderr,
    stdin: {
      destroyed: false,
      write: (chunk: string) => {
        writes.push(chunk);
        return true;
      },
    },
    pid: 4242,
    once: () => child,
    kill: () => true,
  };
  return { child, stdout, stderr, writes };
}

const GROUP: AgentSpawnInfo = { processGroup: true };

/**
 * The service with a fake adapter and a real-shaped process registry.
 *
 * `exit` is how a spec ends the login: `runLogin` resolves with a string for a
 * clean exit and null otherwise, exactly as the adapter does.
 */
function build(
  overrides: {
    loginCodePromptMarkers?: readonly string[];
    loginUrlPattern?: RegExp | null;
    loginPageIsPrinted?: true;
    loginDeviceCodePattern?: RegExp;
    loginArgs?: readonly string[] | null;
    logoutArgs?: readonly string[] | null;
    logoutOk?: boolean;
    /** What each re-check of a signed-in server reads, in order; the last repeats. */
    recheckStatuses?: readonly (AgentMcpServerStatus | 'throws')[];
    /** macOS refuses the account's saved login. */
    loginUnreadable?: boolean;
    onRunLogin?: (options: {
      browserReturns: boolean;
      env?: Record<string, string>;
    }) => void;
  } = {},
) {
  const fake = fakeChild();
  let settle: ((out: string | null) => void) | null = null;
  /** The folder the last `runMcpLogin` was told to run in. */
  let mcpLoginCwd: string | null = null;
  const auth = {
    loginArgs:
      overrides.loginArgs === undefined
        ? ['auth', 'login']
        : overrides.loginArgs,
    loginUnavailableReason: null,
    logoutArgs:
      overrides.logoutArgs === undefined
        ? ['auth', 'logout']
        : overrides.logoutArgs,
    logoutUnavailableReason: null,
    loginCodePromptMarkers: overrides.loginCodePromptMarkers ?? [
      'paste code here',
    ],
    loginUrlPattern: overrides.loginUrlPattern ?? null,
    loginPageIsPrinted: overrides.loginPageIsPrinted,
    loginDeviceCodePattern: overrides.loginDeviceCodePattern,
  };
  // Calls `onSpawn` like the real base does (it forwards it to `runCommand`), so
  // the spec can assert what the SERVICE passes rather than testing a double that
  // silently never offers a child to register.
  const runLogout = vi.fn(
    (options: { onSpawn?: (child: unknown, info: AgentSpawnInfo) => void }) => {
      options.onSpawn?.(fake.child, { processGroup: false });
      return Promise.resolve(overrides.logoutOk !== false);
    },
  );
  const adapter = {
    getConfig: () => ({
      auth,
      identity: { displayName: 'Claude Code' },
      // The SERVER half of the same block. Present so `startMcpLogin` is
      // reachable from these specs at all — the double stands in for the whole
      // adapter, and the service reads both halves.
      mcp: { loginArgs: ['mcp', 'login'], loginUnavailableReason: null },
    }),
    runLogout,
    runMcpLogin: (options: {
      cwd: string;
      onSpawn: (child: unknown, info: AgentSpawnInfo) => void;
    }) => {
      // The folder the sign-in RUNS in is the whole contract of this call — a
      // CLI resolves a server name against it — so the double records it.
      mcpLoginCwd = options.cwd;
      options.onSpawn(fake.child, GROUP);
      return new Promise<string | null>((resolve) => {
        settle = resolve;
      });
    },
    // A CLI that declares no failure wording, which is cursor's real shape —
    // so a clean exit is the whole verdict.
    mcpLoginFailed: () => false,
    runLogin: (options: {
      browserReturns: boolean;
      env?: Record<string, string>;
      onSpawn: (child: unknown, info: AgentSpawnInfo) => void;
    }) => {
      overrides.onRunLogin?.(options);
      options.onSpawn(fake.child, GROUP);
      return new Promise<string | null>((resolve) => {
        settle = resolve;
      });
    },
    // Concrete on the real base over `loginCodePromptMarkers`; reproduced here
    // because the double stands in for the whole adapter. A spy, so a spec can
    // see how much text each read is handed.
    loginWantsCode: vi.fn((output: string) =>
      auth.loginCodePromptMarkers.some((m) =>
        output.toLowerCase().includes(m.toLowerCase()),
      ),
    ),
    // Reached through `CacheResetService.forgetAgent` on an account change.
    forgetAccountCaches: () => 0,
  };
  const registered = new Map<string, { cancel: () => void }>();
  const processes = {
    register: (id: string, handle: { cancel: () => void }) =>
      registered.set(id, handle),
    cancel: (id: string) => {
      registered.get(id)?.cancel();
      return registered.delete(id);
    },
  };
  // Real, not a double: a completed SERVER sign-in retires that folder's agent
  // sessions, and the count it marks is what the tests below observe.
  const sessions = new AgentSessionRegistry();
  // Real too, over a temp file: what the sign-in flows must DROP is what this
  // store holds, and a double would only pin that a method was called.
  const storeDir = mkdtempSync(join(tmpdir(), 'cli-auth-vocab-'));
  const vocabularies = new ModelVocabularyStore({
    file: join(storeDir, 'model-vocabularies.json'),
  });
  // The in-memory mirrors of that store, each answering `forgetAgent` — what an
  // account change must reach besides the store (`CacheResetService`).
  const mirror = () => ({ forgetAgent: vi.fn(() => 0) });
  const mirrors = {
    models: mirror(),
    efforts: mirror(),
    contextWindows: mirror(),
    modelParameters: mirror(),
    skills: mirror(),
  };
  const registry = { for: () => adapter } as unknown as AgentAdapterRegistry;
  const caches = new CacheResetService(
    registry,
    vocabularies,
    mirrors.models as unknown as ModelsService,
    mirrors.efforts as unknown as EffortsService,
    mirrors.contextWindows as unknown as ContextWindowsService,
    mirrors.modelParameters as unknown as ModelParametersService,
    { clearCache: () => 0 } as unknown as AgentMcpService,
    mirrors.skills as unknown as SkillsService,
  );
  const statuses = overrides.recheckStatuses ?? ['connected'];
  let rechecks = 0;
  const mcp = {
    recheckServerHealth: vi.fn(() => {
      const status = statuses[Math.min(rechecks, statuses.length - 1)];
      rechecks += 1;
      return status === 'throws'
        ? Promise.reject(new Error('the dial failed'))
        : Promise.resolve({ status, detail: null });
    }),
    retireSessionsReachedBy: vi.fn(() => Promise.resolve(1)),
  };
  const signIns = new AccountSignIns();
  const savedLogins = {
    recheck: vi.fn((agent: AgentKind, configDir: string | null) => {
      const refused = overrides.loginUnreadable === true;
      if (refused) {
        signIns.noteSavedLogin(agent, configDir, 'refused', { at: Date.now() });
      }
      return Promise.resolve(refused);
    }),
  };
  const service = new CliAuthService(
    registry,
    processes as never,
    new AccountChanges(caches, sessions),
    mcp as unknown as AgentMcpService,
    signIns,
    savedLogins as unknown as SavedLoginService,
  );
  return {
    service,
    signIns,
    savedLogins,
    sessions,
    vocabularies,
    mirrors,
    adapter,
    mcp,
    cleanup: () => rmSync(storeDir, { recursive: true, force: true }),
    fake,
    registered,
    runLogout,
    mcpLoginCwd: () => mcpLoginCwd,
    exit: (out: string | null) => settle?.(out),
  };
}

/** Let the queued microtasks/timers of the service's own polling run. */
const tick = (): Promise<void> =>
  new Promise((r) => {
    setTimeout(r, 20);
  });

describe('CliAuthService — sign-out', () => {
  it('runs the CLI and reports success, with no terminal involved', async () => {
    const { service, runLogout } = build();

    const result = await service.logout({ agent: AgentKind.Claude });

    expect(result).toEqual({
      agent: AgentKind.Claude,
      ok: true,
      unavailableReason: null,
    });
    // Ran, rather than resolved-for-a-terminal. This is the whole difference from
    // `HandoffService.logoutTarget`, which must never spawn.
    expect(runLogout).toHaveBeenCalled();
  });

  it('registers the child, so an abandoned sign-out still dies on shutdown', async () => {
    const { service, registered } = build();
    await service.logout({ agent: AgentKind.Claude });

    // The rule has no short-lived exemption; this is the assertion that enters
    // the `onSpawn` branch rather than trusting it exists.
    expect(
      [...registered.keys()].some((k) => k.startsWith('auth:logout:')),
    ).toBe(true);
  });

  it('answers a CLI with no sign-out command as a refusal, not a crash', async () => {
    const { service, runLogout } = build({ logoutArgs: null });

    const result = await service.logout({ agent: AgentKind.Claude });

    expect(result.ok).toBe(false);
    expect(result.unavailableReason).toContain('no sign-out command');
    expect(runLogout).not.toHaveBeenCalled();
  });

  it('reports a failed sign-out rather than claiming it worked', async () => {
    const { service } = build({ logoutOk: false });

    const result = await service.logout({ agent: AgentKind.Claude });

    expect(result.ok).toBe(false);
    expect(result.unavailableReason).toContain('terminal');
  });
});

describe('CliAuthService — sign-in', () => {
  it('surfaces the URL the CLI printed, and keeps waiting', async () => {
    const { service, fake } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit(
      'data',
      "Opening browser…\nIf the browser didn't open, visit: https://claude.com/cai/oauth/authorize?state=abc\n",
    );

    const session = await started;

    expect(session.url).toBe(
      'https://claude.com/cai/oauth/authorize?state=abc',
    );
    expect(session.status).toBe('waiting');
  });

  it('registers the login child under its own id', async () => {
    const { service, fake, registered } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const session = await started;

    expect(registered.has(`auth:login:${session.id}`)).toBe(true);
  });

  it('asks for a code only once the CLI has actually prompted', async () => {
    const { service, fake } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const session = await started;
    expect(service.status(session.id).status).toBe('waiting');

    fake.stdout.emit('data', 'Paste code here if prompted > ');

    expect(service.status(session.id).status).toBe('needs_code');
  });

  it('never asks for a code from a CLI that declares no prompt', async () => {
    // cursor's shape: it polls to completion. Its real output is fed in verbatim,
    // so an over-eager marker in the shared path would fail here.
    const { service, fake } = build({ loginCodePromptMarkers: [] });
    const started = service.startLogin({ agent: AgentKind.CursorAgent });
    fake.stdout.emit(
      'data',
      'Starting login process...\nWaiting for browser authentication...\nOpen a browser and navigate to this link: https://cursor.com/login?uuid=1\n',
    );
    const session = await started;

    expect(session.status).toBe('waiting');
    expect(session.url).toBe('https://cursor.com/login?uuid=1');
  });

  it('waits for the link the adapter names, never keeping an earlier one', async () => {
    // codex's shape: its local callback server is printed first, and the URL
    // sticks once taken — so taking the first link would keep the wrong one.
    const { service, fake } = build({
      loginCodePromptMarkers: [],
      loginUrlPattern: /^https:\/\/auth\.openai\.com\//,
    });
    const started = service.startLogin({ agent: AgentKind.Codex });
    fake.stdout.emit(
      'data',
      'Starting local login server on http://localhost:1455.\n',
    );
    fake.stdout.emit(
      'data',
      'If your browser did not open, navigate to this URL to authenticate:\n\nhttps://auth.openai.com/oauth/authorize?state=abc\n',
    );
    const session = await started;

    expect(session.url).toBe(
      'https://auth.openai.com/oauth/authorize?state=abc',
    );
  });

  it('shows the code to type on the page, for a CLI that signs in from another device', async () => {
    const { service, fake } = build({
      loginCodePromptMarkers: [],
      loginUrlPattern: /^https:\/\/auth\.openai\.com\//,
      loginDeviceCodePattern: /^\s*([A-Z0-9]{4,6}-[A-Z0-9]{4,6})\s*$/m,
    });
    const started = service.startLogin({ agent: AgentKind.Codex });
    fake.stdout.emit(
      'data',
      '1. Open this link in your browser and sign in to your account\n   \u001b[94mhttps://auth.openai.com/codex/device\u001b[0m\n\n2. Enter this one-time code (expires in 15 minutes)\n   \u001b[94mABCD-12EFG\u001b[0m\n\nDevice codes are a common phishing target. Never share this code.\n',
    );

    expect(await started).toMatchObject({
      url: 'https://auth.openai.com/codex/device',
      message: 'Type this code on the page: ABCD-12EFG',
    });
  });

  it('answers at once when the CLI asks for a code before printing a link', async () => {
    vi.useFakeTimers();
    try {
      const { service, fake } = build();
      let answered: LoginSession | null = null;
      void service.startLogin({ agent: AgentKind.Claude }).then((session) => {
        answered = session;
      });
      fake.stdout.emit('data', 'Paste code here > ');

      await vi.advanceTimersByTimeAsync(URL_WAIT_MS / 4);

      expect(answered).toMatchObject({ status: 'needs_code', url: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for a link while the CLI has asked for nothing, then answers without one', async () => {
    vi.useFakeTimers();
    try {
      const { service, fake } = build();
      let answered: LoginSession | null = null;
      void service.startLogin({ agent: AgentKind.Claude }).then((session) => {
        answered = session;
      });
      fake.stdout.emit('data', 'Opening browser…\n');

      await vi.advanceTimersByTimeAsync(URL_WAIT_MS / 4);
      expect(answered).toBeNull();

      await vi.advanceTimersByTimeAsync(URL_WAIT_MS);
      expect(answered).toMatchObject({ status: 'waiting', url: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers a server sign-in at once when its CLI exits before printing a link', async () => {
    vi.useFakeTimers();
    try {
      const { service, exit } = build({ recheckStatuses: ['needs_auth'] });
      let answered: LoginSession | null = null;
      void service
        .startMcpLogin({
          agent: AgentKind.Claude,
          server: 'linear',
          cwd: process.cwd(),
        })
        .then((session) => {
          answered = session;
        });
      exit('done');

      await vi.advanceTimersByTimeAsync(URL_WAIT_MS / 4);

      expect(answered).toMatchObject({ status: 'verifying', url: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds needs_code across later output, so a filled field cannot vanish', async () => {
    const { service, fake } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'Paste code here > ');
    const session = await started;
    expect(session.status).toBe('needs_code');

    // A CLI that keeps writing (a spinner, a hint) must not drop the state back:
    // the user may be mid-paste, and the field would disappear under them.
    fake.stdout.emit('data', 'still waiting…\n');

    expect(service.status(session.id).status).toBe('needs_code');
  });

  it('writes a submitted code to the CLI and goes back to waiting', async () => {
    const { service, fake } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'Paste code here > ');
    const session = await started;

    const after = service.submitCode(session.id, '  code-123  ');

    // Trimmed and newline-terminated — the CLI is reading a line.
    expect(fake.writes).toEqual(['code-123\n']);
    // `waiting`, not `succeeded`: whether it was the RIGHT code is the CLI's
    // answer to give by exiting.
    expect(after.status).toBe('waiting');
  });

  it('refuses a code the CLI never asked for', async () => {
    // The defensive branch, entered deliberately. A write into the stdin of a
    // process that is polling a browser is swallowed, and the user would be left
    // believing they had answered something.
    const { service, fake } = build({ loginCodePromptMarkers: [] });
    const started = service.startLogin({ agent: AgentKind.CursorAgent });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const session = await started;

    expect(() => service.submitCode(session.id, 'code')).toThrow(
      /not waiting for a code/,
    );
    expect(fake.writes).toEqual([]);
  });

  it('reports a clean exit as succeeded — a claim about the COMMAND, not the account', async () => {
    const { service, fake, exit } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const session = await started;

    exit('done');
    await tick();

    expect(service.status(session.id).status).toBe('succeeded');
  });

  it('reports a non-zero exit as failed, keeping the CLI’s last line', async () => {
    const { service, fake, exit } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\nOAuth failed\n');
    const session = await started;

    exit(null);
    await tick();

    const settled = service.status(session.id);
    expect(settled.status).toBe('failed');
    expect(settled.message).toBe('OAuth failed');
  });

  it('says why claude could not sign in, though it left its code prompt open before saying so', async () => {
    const { service, fake, exit } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit(
      'data',
      "If the browser didn't open, visit: https://x.test/a\nPaste code here if prompted > ",
    );
    const session = await started;
    fake.stderr.emit(
      'data',
      "Couldn't log in: connect ECONNREFUSED 160.79.104.10:443\n",
    );

    exit(null);
    await tick();

    expect(service.status(session.id)).toMatchObject({
      status: 'failed',
      message: "Couldn't log in: connect ECONNREFUSED 160.79.104.10:443",
    });
  });

  it.each(['failed', 'succeeded'] as const)(
    'answers a sign-in that %s with what is known of the account now, not with how it ended',
    async (ended) => {
      const { service, signIns, fake, exit } = build();
      signIns.lapsedOn(AgentKind.Claude, '/');
      const started = service.startLogin({
        agent: AgentKind.Claude,
        configDir: '/',
      });
      fake.stdout.emit('data', 'visit https://x.test/a\n');
      const session = await started;
      fake.stderr.emit('data', 'Login failed: 403\n');
      exit(ended === 'succeeded' ? '' : null);
      await tick();
      const own = service.status(session.id);
      expect(own.status).toBe(ended);
      expect(own.overtakenBy).toBeUndefined();

      const at = Date.now() + 1;
      const reads = (
        login: 'unreadable' | 'signed-out' | 'signed-in',
        n: number,
      ) =>
        signIns.readAccounts(
          [{ agent: 'claude', configDir: '/', login }],
          at + n,
        );

      reads('unreadable', 0);
      expect(service.status(session.id)).toMatchObject({
        status: 'failed',
        message: expect.stringContaining('(Keychain)'),
        overtakenBy: 'keychain',
      });

      reads('signed-out', 1);
      expect(service.status(session.id)).toEqual(own);

      reads('signed-in', 2);
      expect(service.status(session.id).overtakenBy).toBe(
        ended === 'failed' ? 'signed-in' : undefined,
      );
    },
  );

  it('says macOS refused the saved sign-in when that is what a failed sign-in met', async () => {
    const { service, fake, exit, savedLogins } = build({
      loginUnreadable: true,
    });
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\nOAuth failed\n');
    const session = await started;

    exit(null);
    await tick();

    expect(savedLogins.recheck).toHaveBeenCalledWith(AgentKind.Claude, null);
    expect(service.status(session.id)).toMatchObject({
      status: 'failed',
      message:
        "macOS didn't give Claude Code its saved sign-in (Keychain). Signing in can't finish until it does. You are probably still signed in: restart your Mac, then press Check again.",
    });
  });

  it('opens no browser for an account macOS still refuses the saved sign-in of', async () => {
    const { service, signIns, registered } = build({ loginUnreadable: true });
    signIns.lapsedOn(AgentKind.Claude, null);
    signIns.noteSavedLogin(AgentKind.Claude, null, 'refused', {
      at: Date.now(),
    });

    const session = await service.startLogin({ agent: AgentKind.Claude });

    expect(session).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('restart your Mac'),
    });
    expect(service.status(session.id).status).toBe('failed');
    expect(registered.size).toBe(0);
  });

  it('says the browser part was never finished once the time for it ran out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { service, fake, exit } = build();
      const started = service.startLogin({ agent: AgentKind.Claude });
      fake.stdout.emit(
        'data',
        "If the browser didn't open, visit: https://x.test/a\nPaste code here if prompted > ",
      );
      const session = await started;

      await vi.advanceTimersByTimeAsync(LOGIN_TIMEOUT_MS);
      exit(null);
      await vi.advanceTimersByTimeAsync(20);

      expect(service.status(session.id)).toMatchObject({
        status: 'failed',
        message: expect.stringContaining('not finished in the browser'),
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancel reaps the group and sticks, even if the child exits afterwards', async () => {
    const { service, fake, exit } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const session = await started;

    expect(service.cancelLogin(session.id).status).toBe('cancelled');

    // The reaped child then resolves. Overwriting `cancelled` with `failed` here
    // would report the user's own cancel as an error.
    exit(null);
    await tick();
    expect(service.status(session.id).status).toBe('cancelled');
  });

  it('refuses to start for a CLI with no sign-in command', async () => {
    const { service } = build({ loginArgs: null });

    await expect(
      service.startLogin({ agent: AgentKind.Claude }),
    ).rejects.toThrow(/no sign-in command/);
  });

  it('404s an unknown sign-in id rather than inventing a state', () => {
    const { service } = build();

    expect(() => service.status('nope')).toThrow(/no sign-in/);
  });
});

describe('CliAuthService — where a server sign-in runs', () => {
  it('takes a server’s own link even from a CLI whose account URL has a pattern', async () => {
    // The pattern names codex's ACCOUNT authorization host; an MCP server's
    // OAuth link is on that server's provider and must still be surfaced.
    const { service, fake } = build({
      loginUrlPattern: /^https:\/\/auth\.openai\.com\//,
    });
    const started = service.startMcpLogin({
      agent: AgentKind.Codex,
      server: 'linear',
      cwd: process.cwd(),
    });
    fake.stdout.emit(
      'data',
      'Authorize at https://mcp.linear.app/authorize?x=1\n',
    );
    const session = await started;

    expect(session.url).toBe('https://mcp.linear.app/authorize?x=1');
  });

  it('runs in the folder it was given', async () => {
    const { service, fake, mcpLoginCwd } = build();
    const started = service.startMcpLogin({
      agent: AgentKind.Claude,
      server: 'linear',
      cwd: process.cwd(),
    });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    await started;

    expect(mcpLoginCwd()).toBe(realpathSync(process.cwd()));
  });

  it('runs an unfoldered sign-in where the folderless LISTING is taken', async () => {
    // The team editor's case. It lists the servers that do
    // not depend on a folder, which the daemon reads in its own empty
    // directory — so a name shown there resolves in that directory and nowhere
    // else. Signing in anywhere else authenticates a different server or none,
    // which is exactly why this is not "whatever the daemon's cwd happens to
    // be": that would be the repo the app was launched from.
    const { service, fake, mcpLoginCwd } = build();
    const started = service.startMcpLogin({
      agent: AgentKind.Claude,
      server: 'linear',
    });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    await started;

    expect(mcpLoginCwd()).toBe(ensureFolderlessDir());
    expect(mcpLoginCwd()).not.toBe(realpathSync(process.cwd()));
  });
});

describe('CliAuthService — a server sign-in that landed', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Start a sign-in to `linear` and let its CLI exit cleanly. */
  async function signInAndExit(
    options: Parameters<typeof build>[0] = {},
  ): Promise<ReturnType<typeof build> & { id: string }> {
    const harness = build(options);
    const started = harness.service.startMcpLogin({
      agent: AgentKind.Claude,
      server: 'linear',
      cwd: process.cwd(),
    });
    harness.fake.stdout.emit('data', 'visit https://x.test/a\n');
    const { id } = await started;
    harness.exit('done');
    await tick();
    return { ...harness, id };
  }

  it('is not succeeded when the CLI exits, only once the server is seen connected', async () => {
    // claude's claude.ai connectors exit about a second after opening the
    // browser, before the user has authorized anything.
    const { service, mcp, id } = await signInAndExit({
      recheckStatuses: ['needs_auth', 'connected'],
    });

    expect(mcp.recheckServerHealth).toHaveBeenCalledWith(
      AgentKind.Claude,
      realpathSync(process.cwd()),
      'linear',
      { configDir: null },
    );
    expect(service.status(id).status).toBe('verifying');
    expect(mcp.retireSessionsReachedBy).not.toHaveBeenCalled();
    // Ends the poll this real-timer case left armed.
    service.cancelLogin(id);
  });

  it('succeeds and retires the sessions the sign-in reaches once the server connects', async () => {
    const { service, mcp, id } = await signInAndExit();

    expect(service.status(id).status).toBe('succeeded');
    expect(mcp.retireSessionsReachedBy).toHaveBeenCalledWith(
      AgentKind.Claude,
      'signIn',
      realpathSync(process.cwd()),
      null,
      'you signed in to linear',
    );
  });

  it('keeps re-checking with backoff until the server connects', async () => {
    // Plain fake timers, so every boundary is exact: at once, then 2s, then
    // 1.5× that.
    vi.useFakeTimers();
    const harness = build({
      recheckStatuses: ['needs_auth', 'needs_auth', 'connected'],
    });
    const { service, mcp, fake, exit } = harness;
    const started = service.startMcpLogin({
      agent: AgentKind.Claude,
      server: 'linear',
      cwd: process.cwd(),
    });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    await vi.advanceTimersByTimeAsync(200);
    const { id } = await started;
    exit('done');
    await vi.advanceTimersByTimeAsync(0);
    expect(mcp.recheckServerHealth).toHaveBeenCalledTimes(1);
    expect(service.status(id).status).toBe('verifying');

    await vi.advanceTimersByTimeAsync(1_999);
    expect(mcp.recheckServerHealth).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(mcp.recheckServerHealth).toHaveBeenCalledTimes(2);
    expect(service.status(id).status).toBe('verifying');

    await vi.advanceTimersByTimeAsync(2_999);
    expect(mcp.recheckServerHealth).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(mcp.recheckServerHealth).toHaveBeenCalledTimes(3);
    expect(service.status(id).status).toBe('succeeded');
  });

  it('stays cancelled when the sign-in is cancelled while a re-check is out', async () => {
    const harness = build();
    const { service, mcp, fake, exit } = harness;
    let answer: (health: { status: 'connected'; detail: null }) => void = () =>
      undefined;
    mcp.recheckServerHealth.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const started = service.startMcpLogin({
      agent: AgentKind.Claude,
      server: 'linear',
      cwd: process.cwd(),
    });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const { id } = await started;
    exit('done');
    await tick();
    expect(mcp.recheckServerHealth).toHaveBeenCalledTimes(1);

    service.cancelLogin(id);
    answer({ status: 'connected', detail: null });
    await tick();

    expect(service.status(id).status).toBe('cancelled');
    expect(mcp.retireSessionsReachedBy).not.toHaveBeenCalled();
  });

  it('fails honestly when the server never connects in time', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { service, mcp, id } = await signInAndExit({
        recheckStatuses: ['needs_auth'],
      });
      await vi.advanceTimersByTimeAsync(LOGIN_TIMEOUT_MS + 20_000);

      const session = service.status(id);
      expect(session.status).toBe('failed');
      expect(session.message).toContain('linear');
      expect(mcp.retireSessionsReachedBy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('treats a re-check that throws as not connected yet, rather than failing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { service, id } = await signInAndExit({
        recheckStatuses: ['throws', 'connected'],
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(service.status(id).status).toBe('verifying');

      await vi.advanceTimersByTimeAsync(2_000);
      expect(service.status(id).status).toBe('succeeded');
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops re-checking once the sign-in is cancelled', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { service, mcp, id } = await signInAndExit({
        recheckStatuses: ['needs_auth'],
      });
      await vi.advanceTimersByTimeAsync(0);
      service.cancelLogin(id);
      const calls = mcp.recheckServerHealth.mock.calls.length;

      await vi.advanceTimersByTimeAsync(60_000);

      expect(mcp.recheckServerHealth).toHaveBeenCalledTimes(calls);
      expect(service.status(id).status).toBe('cancelled');
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-checks nothing and retires nothing when the sign-in did NOT complete', async () => {
    const { service, fake, exit, mcp } = build();
    const started = service.startMcpLogin({
      agent: AgentKind.Claude,
      server: 'linear',
      cwd: process.cwd(),
    });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const { id } = await started;

    exit(null);
    await tick();

    expect(service.status(id).status).toBe('failed');
    expect(mcp.recheckServerHealth).not.toHaveBeenCalled();
    expect(mcp.retireSessionsReachedBy).not.toHaveBeenCalled();
  });

  it('re-checks nothing for an ACCOUNT sign-in, which is not about a server', async () => {
    const { service, fake, exit, mcp } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const { id } = await started;

    exit('done');
    await tick();

    expect(service.status(id).status).toBe('succeeded');
    expect(mcp.recheckServerHealth).not.toHaveBeenCalled();
  });
});

describe('CliAuthService — what an account change invalidates', () => {
  const VERSION = '2.1.237';
  const MODELS = [{ id: 'opus', label: 'Opus' }];

  it('drops that CLI’s cached vocabularies when an ACCOUNT sign-in lands', async () => {
    // The exact half of the staleness story. A subscription decides which
    // models exist and what each offers, and none of that moves the CLI's
    // `--version` — the only other check a stored answer is held to — so
    // without this the composer would go on offering the previous account's
    // models until the refresh window lapsed.
    const { service, fake, exit, vocabularies, cleanup } = build();
    vocabularies.remember(AgentKind.Claude, null, null, VERSION, MODELS);
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    await started;

    exit('done');
    await tick();

    expect(
      vocabularies.read(AgentKind.Claude, null, null, VERSION, isModelRows),
    ).toBeNull();
    cleanup();
  });

  it('retires that CLI’s kept sessions when an ACCOUNT sign-in lands', async () => {
    // The sign-in a failed turn offers for an expired token must not leave the
    // chat's next message on the process that produced the 401.
    const { service, fake, exit, sessions, cleanup } = build();
    const retired = vi.spyOn(sessions, 'markAgentStale');
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    await started;

    exit('done');
    await tick();

    expect(retired).toHaveBeenCalledWith(
      AgentKind.Claude,
      expect.stringContaining('signed in'),
      'account',
    );
    cleanup();
  });

  it('tells the account sign-in listeners which profile signed in, and only once it succeeded', async () => {
    const { service, fake, exit, signIns, cleanup } = build();
    const heard: [AgentKind, string | null][] = [];
    signIns.onSignedIn((agent, configDir) => heard.push([agent, configDir]));

    const failed = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    await failed;
    exit(null);
    await tick();
    expect(heard).toEqual([]);

    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/b\n');
    await started;
    exit('done');
    await tick();
    expect(heard).toEqual([[AgentKind.Claude, null]]);
    cleanup();
  });

  it('retires them on a completed sign-OUT, and not on a sign-in that failed', async () => {
    const { service, fake, exit, sessions, cleanup } = build();
    const retired = vi.spyOn(sessions, 'markAgentStale');
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    await started;
    exit(null);
    await tick();

    expect(retired).not.toHaveBeenCalled();

    await service.logout({ agent: AgentKind.Claude });

    expect(retired).toHaveBeenCalledWith(
      AgentKind.Claude,
      'signed out',
      'account',
    );
    cleanup();
  });

  it('drops them on a completed sign-OUT too', async () => {
    const { service, vocabularies, cleanup } = build();
    vocabularies.remember(AgentKind.Claude, null, null, VERSION, MODELS);

    await service.logout({ agent: AgentKind.Claude });

    expect(
      vocabularies.read(AgentKind.Claude, null, null, VERSION, isModelRows),
    ).toBeNull();
    cleanup();
  });

  it('keeps them when the sign-in did NOT complete', async () => {
    // A sign-in that failed changed no account, so discarding the vocabulary
    // would buy a cold six-second re-ask and nothing else.
    const { service, fake, exit, vocabularies, cleanup } = build();
    vocabularies.remember(AgentKind.Claude, null, null, VERSION, MODELS);
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    await started;

    exit(null);
    await tick();

    expect(
      vocabularies.read(AgentKind.Claude, null, null, VERSION, isModelRows)
        ?.value,
    ).toEqual(MODELS);
    cleanup();
  });

  it('keeps them for a SERVER sign-in, which changes tools and not models', async () => {
    const { service, fake, exit, vocabularies, cleanup } = build();
    vocabularies.remember(AgentKind.Claude, null, null, VERSION, MODELS);
    const started = service.startMcpLogin({
      agent: AgentKind.Claude,
      server: 'linear',
      cwd: process.cwd(),
    });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    await started;

    exit('done');
    await tick();

    expect(
      vocabularies.read(AgentKind.Claude, null, null, VERSION, isModelRows)
        ?.value,
    ).toEqual(MODELS);
    cleanup();
  });
});

describe('CliAuthService — an account change reaches every cache', () => {
  it('drops the in-memory mirrors too, not only the durable store', async () => {
    // Every mirror is consulted BEFORE the store, so forgetting only the store
    // left the composer offering the previous account's models, efforts and
    // windows for the rest of each TTL.
    const { service, fake, exit, mirrors, cleanup } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    await started;

    exit('done');
    await tick();

    for (const mirror of Object.values(mirrors)) {
      expect(mirror.forgetAgent).toHaveBeenCalledWith(AgentKind.Claude);
    }
    cleanup();
  });
});

describe('CliAuthService — bookkeeping', () => {
  it('forgets an ENDED sign-in once its verdict has had time to be read', async () => {
    // Otherwise every sign-in, with its captured transcript, is kept for the
    // life of the daemon.
    const { service, fake, exit, cleanup } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const session = await started;
    vi.useFakeTimers();
    try {
      exit('done');
      await vi.advanceTimersByTimeAsync(0);
      // Still there for the renderer's next poll…
      expect(service.status(session.id).status).toBe('succeeded');

      await vi.advanceTimersByTimeAsync(SETTLED_LOGIN_RETENTION_MS + 1);

      // …and gone once nothing is left to read it.
      expect(() => service.status(session.id)).toThrow(/no sign-in/);
    } finally {
      vi.useRealTimers();
      cleanup();
    }
  });

  it('reads a bounded tail of the output, however much the CLI prints', async () => {
    // The whole transcript was kept and re-scanned on every chunk — quadratic
    // in a chatty CLI's output. Observed on what each scan is actually handed.
    const { service, fake, adapter, cleanup } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const session = await started;
    const line = `${'progress '.repeat(100)}\n`;
    for (let i = 0; i < 400; i += 1) {
      fake.stdout.emit('data', line);
    }

    const longest = Math.max(
      ...adapter.loginWantsCode.mock.calls.map(([text]) => text.length),
    );
    expect(line.length * 400).toBeGreaterThan(LOGIN_OUTPUT_TAIL_CHARS * 4);
    expect(longest).toBeLessThanOrEqual(LOGIN_OUTPUT_TAIL_CHARS);
    // Nothing a read needs was lost with the head.
    expect(service.status(session.id).url).toBe('https://x.test/a');
    cleanup();
  });

  it('does not ask for the code AGAIN after one was submitted', async () => {
    // The buffer still held the prompt just answered ("Paste code here if
    // prompted"), so the CLI's very next line put the run back to `needs_code`
    // and the code field reappeared under a user who had already pasted.
    const { service, fake, cleanup } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    // The URL too, so `startLogin` answers at once instead of waiting it out.
    fake.stdout.emit(
      'data',
      'visit https://x.test/a\nPaste code here if prompted > ',
    );
    const session = await started;
    service.submitCode(session.id, 'code-123');

    fake.stdout.emit('data', '\nVerifying…\n');

    expect(service.status(session.id).status).toBe('waiting');
    cleanup();
  });

  it('DOES ask again when the CLI prompts again after the submit', async () => {
    // A wrong code, asked for once more: that prompt is new output, and the
    // field has to come back for it.
    const { service, fake, cleanup } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    // The URL too, so `startLogin` answers at once instead of waiting it out.
    fake.stdout.emit(
      'data',
      'visit https://x.test/a\nPaste code here if prompted > ',
    );
    const session = await started;
    service.submitCode(session.id, 'wrong');
    fake.stdout.emit('data', '\nVerifying…\n');

    fake.stdout.emit('data', 'Invalid code. Paste code here if prompted > ');

    expect(service.status(session.id).status).toBe('needs_code');
    cleanup();
  });
});

describe('CliAuthService — a browser on another computer', () => {
  /** A CLI that opens its page and waits on this computer for the browser. */
  const cliWaiting = async (host = '127.0.0.1') => {
    const asked: string[] = [];
    const server = createServer((request, response) => {
      asked.push(request.url ?? '');
      response.writeHead(302, { location: 'https://vendor.test/done' }).end();
    }).listen(0, host);
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const page = `https://vendor.test/authorize?state=s&redirect_uri=${encodeURIComponent(`http://localhost:${port}/callback`)}`;
    return { asked, server, port, page };
  };

  it.each(['127.0.0.1', '::1'])(
    'gives the page the CLI opened and carries the answer back to it on %s',
    async (host) => {
      const { asked, server, port, page } = await cliWaiting(host);
      let returns: boolean | null = null;
      const { service, exit, cleanup } = build({
        onRunLogin: ({ env, browserReturns }) => {
          returns = browserReturns;
          execFileSync(env!.BROWSER!, [page]);
        },
      });
      const own = vi.fn(async () => undefined);
      service.onOwnSignIn(own);
      const session = await service.startLogin({
        agent: AgentKind.Claude,
        browser: 'elsewhere',
      });
      expect(returns).toBe(true);
      expect(session).toMatchObject({
        url: page,
        returnsTo: { host: 'localhost', port, path: '/callback' },
      });

      await service.returned(session.id, 'code=c&state=s');
      expect(asked).toEqual(['/callback?code=c&state=s']);
      exit('');
      await tick();
      expect(service.status(session.id).status).toBe('succeeded');
      expect(own).toHaveBeenCalledWith(AgentKind.Claude);
      server.close();
      cleanup();
    },
  );

  it('passes over another program at the first address of localhost', async () => {
    const { asked, server, port, page } = await cliWaiting('::1');
    const other = createServer((_, response) => {
      response.writeHead(404).end();
    }).listen(port, '127.0.0.1');
    await once(other, 'listening');
    const { service, cleanup } = build({
      onRunLogin: ({ env }) => execFileSync(env!.BROWSER!, [page]),
    });
    const { id } = await service.startLogin({
      agent: AgentKind.Claude,
      browser: 'elsewhere',
    });
    await service.returned(id, 'code=c');
    expect(asked).toEqual(['/callback?code=c']);
    server.close();
    await expect(service.returned(id, 'code=c')).rejects.toThrow(
      'did not take the answer',
    );
    other.close();
    cleanup();
  });

  it('tells of a page the CLI opened after it was asked, and where that one comes back to', async () => {
    const pageBackTo = (port: number): string =>
      `https://vendor.test/authorize?redirect_uri=${encodeURIComponent(`http://127.0.0.1:${port}/callback`)}`;
    let browser = '';
    const { service, fake, cleanup } = build({
      onRunLogin: ({ env }) => {
        browser = env!.BROWSER!;
      },
    });
    const started = service.startLogin({
      agent: AgentKind.Claude,
      browser: 'elsewhere',
    });
    fake.stdout.emit('data', `visit ${pageBackTo(4001)}\n`);
    const { id, returnsTo } = await started;
    expect(returnsTo?.port).toBe(4001);
    execFileSync(browser, [pageBackTo(4002)]);
    expect(service.status(id)).toMatchObject({
      url: pageBackTo(4002),
      returnsTo: { host: '127.0.0.1', port: 4002, path: '/callback' },
    });
    cleanup();
  });

  it('tells of a printed page that is the whole sign-in at once, with no wait for another', async () => {
    const { service, fake, cleanup } = build({ loginPageIsPrinted: true });
    const started = service.startLogin({
      agent: AgentKind.CursorAgent,
      browser: 'elsewhere',
    });
    fake.stdout.emit('data', 'navigate to this link: https://x.test/a\n');
    expect(await started).toMatchObject({
      status: 'waiting',
      url: 'https://x.test/a',
    });
    cleanup();
  });

  it('takes no answer for a sign-in whose browser is here', async () => {
    const { service, fake, cleanup } = build();
    const started = service.startLogin({ agent: AgentKind.Claude });
    fake.stdout.emit('data', 'visit https://x.test/a\n');
    const { id, returnsTo } = await started;
    expect(returnsTo).toBeUndefined();
    await expect(service.returned(id, 'code=c')).rejects.toThrow(
      'waits for no answer',
    );
    cleanup();
  });
});

/** The shape guard the store takes — the models listing's, in miniature. */
function isModelRows(value: unknown): value is { id: string; label: string }[] {
  return Array.isArray(value);
}
