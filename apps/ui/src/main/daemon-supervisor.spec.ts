import { type ChildProcess, spawn as nodeSpawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Settings } from '../shared/contracts';
import { DAEMON_INSPECT_PORT, DEFAULT_SETTINGS } from '../shared/contracts';

const mocks = vi.hoisted(() => ({
  app: {
    isPackaged: false,
    getPath: vi.fn(() => '/tmp/geniro-supervisor-spec'),
    getAppPath: vi.fn(() => '/tmp/geniro-supervisor-spec/app'),
    getSystemLocale: vi.fn(() => 'ru-RU'),
  },
  loginShellPath: vi.fn(async () => null),
  readSettings: vi.fn((): Settings => ({
    // Spread the real defaults: only cliPaths matters to these specs, and
    // restating every field turns each new Settings key into a spec edit.
    ...DEFAULT_SETTINGS,
    onboardingComplete: true,
    cliPaths: { claude: '/opt/tools/claude' },
  })),
}));

vi.mock('electron', () => ({ app: mocks.app }));
vi.mock('./login-shell-path', () => ({
  loginShellPath: mocks.loginShellPath,
}));
vi.mock('./settings', () => ({ readSettings: mocks.readSettings }));

import type {
  DaemonExitNote,
  DaemonInfo,
  DaemonStopCause,
} from './daemon-pidfile';
import {
  DAEMON_EXIT_NOTE_NAME,
  DAEMON_MIGRATION_EXIT_CODE,
  writeExitNote,
} from './daemon-pidfile';
import {
  daemonBaseEnv,
  DaemonMigrationFailedError,
  DaemonSupervisor,
  type DaemonSupervisorOptions,
  defaultCheckBusy,
  defaultCheckHealth,
  defaultCheckIdentity,
  defaultReadStartTime,
  SYSTEM_LOCALE_ENV,
  TASKPOLICY_PATH,
} from './daemon-supervisor';

class FakeChild extends EventEmitter {
  constructor(readonly pid = 4242) {
    super();
  }
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  exitCode: number | null = null;
  signals: NodeJS.Signals[] = [];
  kill(signal: NodeJS.Signals = 'SIGTERM'): boolean {
    this.signals.push(signal);
    return true;
  }
}

/** One CLI's override out of the daemon's `GENIRO_CLI_PATHS` map. */
function cliPathOf(
  env: NodeJS.ProcessEnv | undefined,
  kind: string,
): string | undefined {
  const map = JSON.parse(env?.GENIRO_CLI_PATHS ?? '{}') as Record<
    string,
    string
  >;
  return map[kind];
}

/** The start time every fake daemon records, and the kernel reports back by default. */
const RECORDED_START = 5_000;

function info(overrides: Partial<DaemonInfo> = {}): DaemonInfo {
  return {
    pid: 1111,
    host: '127.0.0.1',
    port: 4823,
    token: 'tok',
    mainToken: 'main-tok',
    version: '0.1.0',
    // The entry `make()` below resolves to. It does not exist on disk, so the
    // supervisor cannot stat its own copy and falls back to the version gate —
    // which is what every test in this file is about.
    entry: { path: '/bundle/daemon/dist/main.js', mtimeMs: 1, size: 2 },
    pidStartedAtMs: RECORDED_START,
    startedAt: '2026-07-04T00:00:00Z',
    ...overrides,
  };
}

interface Harness {
  supervisor: DaemonSupervisor;
  child: FakeChild;
  spawned: { command: string; env?: NodeJS.ProcessEnv; args: string[] }[];
  kills: { pid: number; signal: NodeJS.Signals }[];
  removed: string[];
  /** Each stop cause recorded, with how many signals the child had seen by then. */
  causes: { cause: DaemonStopCause; signalsBefore: number }[];
  exits: DaemonExitNote[];
  setPidfile(next: DaemonInfo | null): void;
}

function harness(opts: {
  pidfile: DaemonInfo | null;
  alive?: (pid: number) => boolean;
  /** May return a Promise so a test can park the supervisor mid-health-poll. */
  healthy?:
    boolean | ((current: DaemonInfo | null) => boolean | Promise<boolean>);
  identified?: boolean;
  /** Whether the running daemon reports work in flight. Idle unless a test says. */
  busy?: boolean;
  bundled?: string | null;
  killPid?: (pid: number, signal: NodeJS.Signals) => void;
  onKill?: (pid: number, signal: NodeJS.Signals) => void;
  graceMs?: number;
  pollMs?: number;
  compactionPending?: boolean;
  /** The kernel's start time for a pid — the recorded one, unless a test says. */
  startTime?: (pid: number) => number | null;
  stopWaitMs?: number;
  onStarted?: DaemonSupervisorOptions['onStarted'];
  extra?: Partial<DaemonSupervisorOptions>;
}): Harness {
  let pidfile = opts.pidfile;
  const child = new FakeChild();
  const spawned: Harness['spawned'] = [];
  const kills: { pid: number; signal: NodeJS.Signals }[] = [];
  const killedPids = new Set<number>();
  const removed: string[] = [];
  const causes: Harness['causes'] = [];
  const exits: DaemonExitNote[] = [];
  const options: DaemonSupervisorOptions = {
    spawn: ((cmd: string, args: string[], o: { env?: NodeJS.ProcessEnv }) => {
      // argv is recorded, not discarded: the daemon's inspector is a LAUNCH
      // flag, so argv is the only place the debugger toggle is observable.
      spawned.push({ ...o, command: cmd, args });
      // The spawned daemon "writes" its pidfile with the child's own pid.
      pidfile = info({ pid: child.pid, version: '0.2.0' });
      return child;
    }) as unknown as DaemonSupervisorOptions['spawn'],
    readDaemonInfo: () => pidfile,
    isAlive: opts.alive ?? ((pid) => !killedPids.has(pid)),
    checkHealth: async () =>
      typeof opts.healthy === 'function'
        ? opts.healthy(pidfile)
        : (opts.healthy ?? true),
    checkIdentity: async () => opts.identified ?? true,
    checkBusy: async () => opts.busy ?? false,
    compactionPending: () => opts.compactionPending ?? false,
    killPid:
      opts.killPid ??
      ((pid, signal) => {
        kills.push({ pid, signal });
        if (signal === 'SIGKILL') {
          killedPids.add(pid);
        }
        opts.onKill?.(pid, signal);
      }),
    resolveEntry: () => '/bundle/daemon/dist/main.js',
    bundledVersion: () => (opts.bundled === undefined ? '0.2.0' : opts.bundled),
    removePidfile: (path) => removed.push(path),
    writeStopCause: (cause) =>
      causes.push({
        cause,
        signalsBefore: child.signals.length + kills.length,
      }),
    writeExitNote: (exit) => exits.push(exit),
    pollIntervalMs: opts.pollMs ?? 1,
    shutdownGraceMs: opts.graceMs ?? 15,
    readStartTime: opts.startTime ?? (() => RECORDED_START),
    ...(opts.stopWaitMs === undefined ? {} : { stopWaitMs: opts.stopWaitMs }),
    ...(opts.onStarted ? { onStarted: opts.onStarted } : {}),
    platform: 'linux',
    ...opts.extra,
  };
  return {
    supervisor: new DaemonSupervisor(options),
    child,
    spawned,
    kills,
    removed,
    causes,
    exits,
    setPidfile: (next) => {
      pidfile = next;
    },
  };
}

beforeEach(() => {
  // Reset explicitly: it is a plain property, so a test that flips it to
  // reach the packaged branch would otherwise leak into every later spec —
  // silently changing whether the daemon spawns with an inspector.
  mocks.app.isPackaged = false;
  mocks.readSettings.mockReturnValue({
    ...DEFAULT_SETTINGS,
    onboardingComplete: true,
    cliPaths: { claude: '/opt/tools/claude' },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('defaultCheckHealth', () => {
  it('accepts only the expected Geniro health response shape', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      // The real wire shape: @packages/http-server's HealthStatus.Ok ('Ok').
      json: async () => ({ status: 'Ok', version: '1.0.0' }),
    });
    await expect(defaultCheckHealth('127.0.0.1', 4823)).resolves.toBe(true);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ service: 'not-geniro' }),
    });
    await expect(defaultCheckHealth('127.0.0.1', 4823)).resolves.toBe(false);

    // A case drift ('ok' vs the enum's 'Ok') must be rejected — this exact
    // mismatch shipped once and made every daemon spawn time out as unhealthy.
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ status: 'ok', version: '1.0.0' }),
    });
    await expect(defaultCheckHealth('127.0.0.1', 4823)).resolves.toBe(false);
  });

  it('proves daemon identity with the launch bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      defaultCheckIdentity({
        host: '127.0.0.1',
        port: 4823,
        token: 'secret-token',
        version: '1.0.0',
        startedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:4823/v1/chats',
      expect.objectContaining({
        headers: { authorization: 'Bearer secret-token' },
      }),
    );
  });
});

describe('DaemonSupervisor.start', () => {
  it('reuses a healthy daemon whose version matches the bundled daemon', async () => {
    const h = harness({ pidfile: info({ version: '0.2.0' }) });

    const handle = await h.supervisor.start();

    expect(handle.port).toBe(4823);
    expect(h.spawned).toHaveLength(0);
    expect(h.kills).toHaveLength(0);
    // Adopted, not owned: stop() must leave the shared daemon running.
    await h.supervisor.stop();
    expect(h.child.signals).toHaveLength(0);
    // And say nothing about it: a note for a stop that never happened would
    // describe that daemon's next SIGKILL as a quit.
    expect(h.causes).toEqual([]);
  });

  it('kills and respawns a healthy daemon left over from another version', async () => {
    // Fake timers so the SIGTERM→exit window is deterministic (no wall-clock
    // race — testing.md bans nondeterminism).
    vi.useFakeTimers();
    try {
      let alive = true;
      const h = harness({
        pidfile: info({ pid: 1111, version: '0.1.0' }),
        alive: () => alive,
        graceMs: 50,
      });
      // The stale daemon exits promptly on SIGTERM, inside the grace window.
      setTimeout(() => {
        alive = false;
      }, 5);

      const started = h.supervisor.start();
      await vi.advanceTimersByTimeAsync(20);
      const handle = await started;

      expect(h.kills).toEqual([{ pid: 1111, signal: 'SIGTERM' }]);
      expect(h.causes).toEqual([{ cause: 'restart', signalsBefore: 0 }]);
      expect(h.removed).toHaveLength(1);
      expect(h.spawned).toHaveLength(1);
      expect(handle.version).toBe('0.2.0');
    } finally {
      vi.useRealTimers();
    }
  });

  it('escalates a stale-version daemon that ignores SIGTERM to SIGKILL', async () => {
    vi.useFakeTimers();
    try {
      let staleAlive = true;
      const h = harness({
        pidfile: info({ pid: 1111, version: '0.1.0' }),
        alive: (pid) => (pid === 1111 ? staleAlive : true),
        onKill: (_pid, signal) => {
          if (signal === 'SIGKILL') {
            staleAlive = false;
          }
        },
        graceMs: 50,
      });

      const started = h.supervisor.start();
      await vi.advanceTimersByTimeAsync(1_100);
      await started;

      expect(h.kills).toEqual([
        { pid: 1111, signal: 'SIGTERM' },
        { pid: 1111, signal: 'SIGKILL' },
      ]);
      expect(h.exits).toEqual([
        {
          pid: 1111,
          code: null,
          signal: 'SIGKILL',
          at: expect.any(Date),
          killedAfterMs: 50,
        },
      ]);
      expect(h.spawned).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not spawn a replacement while the stale daemon remains alive after SIGKILL', async () => {
    vi.useFakeTimers();
    try {
      const h = harness({
        pidfile: info({ pid: 1111, version: '0.1.0' }),
        alive: (pid) => pid === 1111,
        graceMs: 50,
        pollMs: 5,
      });

      const started = h.supervisor.start();
      await vi.advanceTimersByTimeAsync(1_200);

      await expect(started).rejects.toThrow(/remained alive|SIGKILL/i);
      expect(h.spawned).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips the version gate when the bundled version is unreadable', async () => {
    const h = harness({ pidfile: info({ version: '0.1.0' }), bundled: null });

    const handle = await h.supervisor.start();

    expect(handle.version).toBe('0.1.0');
    expect(h.spawned).toHaveLength(0);
    expect(h.kills).toHaveLength(0);
  });

  it('sweeps a dead daemon pidfile and spawns fresh without signalling the corpse', async () => {
    const h = harness({
      pidfile: info({ pid: 1111 }),
      alive: (pid) => pid !== 1111,
    });

    const handle = await h.supervisor.start();

    expect(h.kills).toHaveLength(0);
    expect(h.removed).toHaveLength(1);
    expect(h.spawned).toHaveLength(1);
    expect(handle.version).toBe('0.2.0');
  });

  it('fails closed for an alive unhealthy pid instead of signalling or duplicating it', async () => {
    const h = harness({
      pidfile: info({ pid: 1111 }),
      alive: () => true,
      healthy: false,
    });

    await expect(h.supervisor.start()).rejects.toThrow(
      /failed identity\/health verification/,
    );

    expect(h.kills).toHaveLength(0);
    expect(h.spawned).toHaveLength(0);
  });

  it('fails closed when an alive stale-version daemon cannot be signalled', async () => {
    const h = harness({
      pidfile: info({ pid: 1111, version: '0.1.0' }),
      alive: () => true,
      killPid: () => {
        const error = new Error(
          'operation not permitted',
        ) as NodeJS.ErrnoException;
        error.code = 'EPERM';
        throw error;
      },
    });

    await expect(h.supervisor.start()).rejects.toThrow(
      /operation not permitted|signal|refus/i,
    );

    expect(h.removed).toHaveLength(0);
    expect(h.spawned).toHaveLength(0);
  });

  it('passes the Settings cliPaths override into the daemon spawn env', async () => {
    const h = harness({ pidfile: null });

    await h.supervisor.start();

    expect(h.spawned).toHaveLength(1);
    // ONE map for every CLI — the twin of the daemon's `resolveAgentBinary` —
    // carrying only the kinds the user overrode.
    expect(
      JSON.parse(h.spawned[0]?.env?.GENIRO_CLI_PATHS ?? '{}') as unknown,
    ).toEqual({ claude: '/opt/tools/claude' });
  });

  it("hands the daemon the Mac's locale for its children's LANG", async () => {
    const h = harness({ pidfile: null });

    await h.supervisor.start();

    expect(h.spawned[0]?.env?.[SYSTEM_LOCALE_ENV]).toBe('ru-RU');
  });

  it('names the locale variable the daemon reads', () => {
    const daemon = readFileSync(
      join(__dirname, '../../../daemon/src/v1/agents/utils/child-locale.ts'),
      'utf8',
    );
    expect(daemon).toContain(
      `export const SYSTEM_LOCALE_ENV = '${SYSTEM_LOCALE_ENV}';`,
    );
  });

  it('puts ~/.grok/bin on the daemon PATH, so its spawns find grok where Settings does', async () => {
    const h = harness({ pidfile: null });

    await h.supervisor.start();

    expect(h.spawned[0]?.env?.PATH?.split(':')).toContain(
      join(homedir(), '.grok', 'bin'),
    );
  });

  it('opens the inspector in dev by default, ahead of the entry script', async () => {
    // DEFAULT_SETTINGS leaves `daemonInspect` unchosen, and `isPackaged` is
    // false in this harness — the dev launch.
    const h = harness({ pidfile: null });

    await h.supervisor.start();

    expect(h.spawned).toHaveLength(1);
    // Order is load-bearing, not cosmetic: node reads `--inspect` only from
    // the argv AHEAD of the script path — placed after, it is handed to the
    // daemon as one of its own arguments and silently does nothing.
    expect(h.spawned[0]?.args).toEqual([
      `--inspect=127.0.0.1:${DAEMON_INSPECT_PORT}`,
      '/bundle/daemon/dist/main.js',
    ]);
  });

  it("takes its own inspector port, never node's default 9229 that every dev server wants", async () => {
    const h = harness({ pidfile: null });

    await h.supervisor.start();

    expect(h.spawned[0]?.args).toContain('--inspect=127.0.0.1:47619');
    expect(h.spawned[0]?.args.join(' ')).not.toContain(':9229');
  });

  it('opens no inspector in a packaged build, from the same unchosen setting', async () => {
    mocks.app.isPackaged = true;
    const h = harness({ pidfile: null });

    await h.supervisor.start();

    expect(h.spawned).toHaveLength(1);
    // Nothing debugger-shaped at all, rather than "not the exact string the
    // test above spells": an inspector opened under any spelling is what this
    // refuses, and `--inspect-brk` would additionally hang the daemon before
    // it ever listened.
    expect(h.spawned[0]?.args.filter((a) => a.startsWith('--inspect'))).toEqual(
      [],
    );
  });

  it('honours an explicit choice over the per-build default, in both directions', async () => {
    mocks.readSettings.mockReturnValue({
      ...DEFAULT_SETTINGS,
      onboardingComplete: true,
      daemonInspect: false,
    });
    const off = harness({ pidfile: null });
    await off.supervisor.start();
    // Dev, where the default is ON — a developer who closed the port keeps it
    // closed.
    expect(
      off.spawned[0]?.args.filter((a) => a.startsWith('--inspect')),
    ).toEqual([]);

    mocks.app.isPackaged = true;
    mocks.readSettings.mockReturnValue({
      ...DEFAULT_SETTINGS,
      onboardingComplete: true,
      daemonInspect: true,
    });
    const on = harness({ pidfile: null });
    await on.supervisor.start();
    // Packaged, where the default is OFF — a user debugging an installed app
    // gets the port they asked for.
    expect(on.spawned[0]?.args).toContain(
      `--inspect=127.0.0.1:${DAEMON_INSPECT_PORT}`,
    );
  });

  it('terminates a spawned child that never becomes healthy before the startup deadline', async () => {
    vi.useFakeTimers();
    try {
      const h = harness({
        pidfile: null,
        healthy: false,
        graceMs: 50,
        pollMs: 5_000,
      });

      const started = h.supervisor.start();
      const rejected = expect(started).rejects.toThrow(
        /did not become healthy/,
      );
      await vi.advanceTimersByTimeAsync(100_000);
      await rejected;

      expect(h.child.signals[0]).toBe('SIGTERM');
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits past the startup deadline for a start that compacts the database first', async () => {
    vi.useFakeTimers();
    try {
      const h = harness({
        pidfile: null,
        healthy: false,
        graceMs: 50,
        pollMs: 5_000,
        compactionPending: true,
      });

      let settled = false;
      const started = h.supervisor.start().then(
        () => {
          settled = true;
        },
        () => {
          settled = true;
        },
      );
      await vi.advanceTimersByTimeAsync(10 * 60_000);

      expect(settled).toBe(false);
      expect(h.child.signals).toEqual([]);
      await vi.advanceTimersByTimeAsync(30 * 60_000);
      await started;
      expect(h.child.signals[0]).toBe('SIGTERM');
    } finally {
      vi.useRealTimers();
    }
  });

  it('extends the start deadline on each GENIRO_DAEMON_MIGRATING line', async () => {
    vi.useFakeTimers();
    try {
      let ready = false;
      const progress: unknown[] = [];
      const h = harness({
        pidfile: null,
        healthy: () => ready,
        graceMs: 50,
        pollMs: 1_000,
        extra: { onMigrating: (step) => progress.push(step) },
      });

      let settled = false;
      const started = h.supervisor.start().finally(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(80_000);
      // Split mid-line, as a pipe may deliver it.
      h.child.stdout.emit(
        'data',
        Buffer.from('booting\nGENIRO_DAEMON_MIGRATING {"id":"0002-x",'),
      );
      h.child.stdout.emit('data', Buffer.from('"step":1,"of":2}\n'));
      expect(h.supervisor.getMigration()).toEqual({
        id: '0002-x',
        step: 1,
        of: 2,
      });
      await vi.advanceTimersByTimeAsync(80_000);

      expect(settled).toBe(false);
      expect(h.child.signals).toEqual([]);
      ready = true;
      await vi.advanceTimersByTimeAsync(1_000);
      await started;
      expect(progress).toEqual([{ id: '0002-x', step: 1, of: 2 }, null]);
      expect(h.supervisor.getMigration()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('still times out a start whose last heartbeat is older than the deadline', async () => {
    vi.useFakeTimers();
    try {
      const h = harness({
        pidfile: null,
        healthy: false,
        graceMs: 50,
        pollMs: 1_000,
      });
      const started = h.supervisor.start().catch((err: unknown) => err);
      await vi.advanceTimersByTimeAsync(10_000);
      h.child.stdout.emit(
        'data',
        Buffer.from(
          'GENIRO_DAEMON_MIGRATING {"id":"0002-x","step":1,"of":1}\n',
        ),
      );
      await vi.advanceTimersByTimeAsync(95_000);

      expect(String(await started)).toMatch(/did not become healthy/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives a start a fresh deadline at each boot step it reports', async () => {
    vi.useFakeTimers();
    try {
      let ready = false;
      const h = harness({
        pidfile: null,
        healthy: () => ready,
        graceMs: 50,
        pollMs: 1_000,
      });
      let settled = false;
      const started = h.supervisor.start().finally(() => {
        settled = true;
      });
      for (const step of ['modules', 'migrations', 'team-ledger']) {
        await vi.advanceTimersByTimeAsync(80_000);
        // Split mid-line, as a pipe may deliver it.
        h.child.stdout.emit('data', Buffer.from('GENIRO_DAEMON_BOO'));
        h.child.stdout.emit('data', Buffer.from(`TING ${step}\n`));
      }
      await vi.advanceTimersByTimeAsync(80_000);

      expect(settled).toBe(false);
      expect(h.child.signals).toEqual([]);
      ready = true;
      await vi.advanceTimersByTimeAsync(1_000);
      await started;
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends a start that stops reporting boot steps a deadline after the last one', async () => {
    vi.useFakeTimers();
    try {
      const h = harness({
        pidfile: null,
        healthy: false,
        graceMs: 50,
        pollMs: 1_000,
      });
      let settled = false;
      const started = h.supervisor
        .start()
        .catch((err: unknown) => err)
        .finally(() => {
          settled = true;
        });
      await vi.advanceTimersByTimeAsync(10_000);
      h.child.stdout.emit(
        'data',
        Buffer.from('GENIRO_DAEMON_BOOTING migrations\n'),
      );
      await vi.advanceTimersByTimeAsync(89_000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(3_000);

      expect(String(await started)).toMatch(/did not become healthy/);
      expect(h.child.signals[0]).toBe('SIGTERM');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['the same step printed again', 'modules', 'modules'],
    ['a step the daemon has already passed', 'schema', 'modules'],
    ['a step it does not know', 'modules', 'still-busy'],
  ])(
    'gives no more time for %s, so a hung start still ends',
    async (_case, first, then) => {
      vi.useFakeTimers();
      try {
        const h = harness({
          pidfile: null,
          healthy: false,
          graceMs: 50,
          pollMs: 1_000,
        });
        let settled = false;
        const started = h.supervisor
          .start()
          .catch((err: unknown) => err)
          .finally(() => {
            settled = true;
          });
        await vi.advanceTimersByTimeAsync(10_000);
        h.child.stdout.emit(
          'data',
          Buffer.from(`GENIRO_DAEMON_BOOTING ${first}\n`),
        );
        await vi.advanceTimersByTimeAsync(60_000);
        h.child.stdout.emit(
          'data',
          Buffer.from(`GENIRO_DAEMON_BOOTING ${then}\n`),
        );
        await vi.advanceTimersByTimeAsync(32_000);

        expect(settled).toBe(true);
        expect(String(await started)).toMatch(/did not become healthy/);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('reports work a restart would kill, and none without a daemon', async () => {
    const idle = harness({ pidfile: null });
    expect(await idle.supervisor.isServingWork()).toBe(false);
    await idle.supervisor.start();
    expect(await idle.supervisor.isServingWork()).toBe(false);

    const busy = harness({ pidfile: null, busy: true });
    await busy.supervisor.start();
    expect(await busy.supervisor.isServingWork()).toBe(true);
  });

  it('waits out a slow boot instead of killing it — a large profile took 19 s on a cold cache', async () => {
    vi.useFakeTimers();
    try {
      const healthyAt = Date.now() + 20_000;
      const h = harness({
        pidfile: null,
        healthy: () => Date.now() >= healthyAt,
        graceMs: 50,
        pollMs: 1_000,
      });

      const started = h.supervisor.start();
      await vi.advanceTimersByTimeAsync(21_000);

      // Under the old 15 s deadline this child was SIGTERMed and the start
      // rejected, so the user's Retry booted the whole history a second time.
      await expect(started).resolves.toMatchObject({ port: 4823 });
      expect(h.child.signals).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('coalesces concurrent start() calls into one spawn and one shared handle', async () => {
    const h = harness({ pidfile: null });

    const first = h.supervisor.start();
    const second = h.supervisor.start();

    // The second caller joins the in-flight promise — it must never re-run the
    // pidfile check while the first spawn is mid-flight (two daemons would
    // otherwise both pass it and both spawn).
    expect(second).toBe(first);
    const [a, b] = await Promise.all([first, second]);
    expect(b).toBe(a);
    expect(a.port).toBe(4823);
    expect(h.spawned).toHaveLength(1);
  });
});

describe('DaemonSupervisor.restart', () => {
  it('replaces an adopted daemon and reloads CLI settings', async () => {
    vi.useFakeTimers();
    try {
      const h = harness({
        pidfile: info({ pid: 1111, version: '0.2.0' }),
        graceMs: 25,
      });
      await h.supervisor.start();
      mocks.readSettings.mockReturnValue({
        ...DEFAULT_SETTINGS,
        onboardingComplete: true,
        cliPaths: { 'cursor-agent': '/opt/tools/cursor-agent' },
      });

      const restarted = h.supervisor.restart();
      await vi.advanceTimersByTimeAsync(50);
      await restarted;

      expect(h.kills).toEqual([
        { pid: 1111, signal: 'SIGTERM' },
        { pid: 1111, signal: 'SIGKILL' },
      ]);
      // Recorded before the first signal, so the replacement reads it.
      expect(h.causes).toEqual([{ cause: 'restart', signalsBefore: 0 }]);
      expect(h.spawned).toHaveLength(1);
      // The supervisor hands the daemon NO credential: cursor-agent carries its
      // own login. Re-adding the Keychain read would put this name back.
      expect(h.spawned[0]?.env?.GENIRO_CURSOR_API_KEY).toBeUndefined();
      expect(
        (
          JSON.parse(h.spawned[0]?.env?.GENIRO_CLI_PATHS ?? '{}') as Record<
            string,
            string
          >
        )['cursor-agent'],
      ).toBe('/opt/tools/cursor-agent');
    } finally {
      vi.useRealTimers();
    }
  });

  it('restart() overlapping a mid-boot start() waits for the boot instead of disowning the child', async () => {
    const h = harness({ pidfile: null, healthy: true });

    const started = h.supervisor.start();
    // The spawn already fired; the health poll is in flight.
    expect(h.spawned).toHaveLength(1);
    const restarted = h.supervisor.restart();

    await started;
    const handle = await restarted;

    // The freshly booted child is properly terminated as part of the restart
    // — never silently nulled out mid-boot (which orphaned it: no signal, no
    // ownership, invisible to stop()).
    expect(
      h.kills.some((k) => k.pid === h.child.pid && k.signal === 'SIGTERM'),
    ).toBe(true);
    expect(h.spawned).toHaveLength(2);
    expect(handle).not.toBeNull();
  });

  it('supersedes a mid-flight restart: the overlapping restart() joins the same promise and the surviving daemon is spawned from the later settings', async () => {
    vi.useFakeTimers();
    try {
      const dead = new Set<number>();
      // One-shot gate on the first replacement daemon's health poll — the
      // deterministic interposition point "restart #1 has already spawned,
      // but its restartNow has not yet returned to the generation check".
      let releaseFirstHealth!: (healthy: boolean) => void;
      let firstHealthGate: Promise<boolean> | null = new Promise((resolve) => {
        releaseFirstHealth = resolve;
      });
      const h = harness({
        pidfile: info({ pid: 1111, version: '0.2.0' }),
        alive: (pid) => !dead.has(pid),
        healthy: (current) => {
          if (current?.pid === 4242 && firstHealthGate) {
            const gate = firstHealthGate;
            firstHealthGate = null;
            return gate;
          }
          return true;
        },
        // Every daemon in this scenario exits promptly on SIGTERM.
        onKill: (pid, signal) => {
          if (signal === 'SIGTERM') {
            dead.add(pid);
          }
        },
        graceMs: 500,
        pollMs: 5,
      });
      await h.supervisor.start(); // adopt the running same-version daemon
      expect(h.spawned).toHaveLength(0);

      const first = h.supervisor.restart();
      await vi.advanceTimersByTimeAsync(0);
      // Restart #1 terminated the adopted daemon and spawned a replacement
      // from the settings AS THEY WERE, and is now parked on the gate.
      expect(h.spawned).toHaveLength(1);
      expect(cliPathOf(h.spawned[0]?.env, 'claude')).toBe('/opt/tools/claude');

      mocks.readSettings.mockReturnValue({
        ...DEFAULT_SETTINGS,
        onboardingComplete: true,
        cliPaths: { claude: '/opt/tools/claude-superseding' },
      });
      const second = h.supervisor.restart();
      // Coalesced: the overlapping restart shares the in-flight promise.
      expect(second).toBe(first);

      releaseFirstHealth(true);
      const finalHandle = await first;

      // The generation bumped mid-flight, so the loop went around once more:
      // the first replacement was itself terminated and the SURVIVING daemon
      // was spawned from the settings as of AFTER the second restart() call.
      expect(h.spawned).toHaveLength(2);
      expect(cliPathOf(h.spawned[1]?.env, 'claude')).toBe(
        '/opt/tools/claude-superseding',
      );
      expect(h.kills).toEqual([
        { pid: 1111, signal: 'SIGTERM' },
        { pid: 4242, signal: 'SIGTERM' },
      ]);
      expect(h.supervisor.getHandle()).toBe(finalHandle);
      await expect(second).resolves.toBe(finalHandle);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('DaemonSupervisor.stop', () => {
  it('SIGTERMs the owned child and escalates to SIGKILL when it will not exit', async () => {
    const h = harness({ pidfile: null, graceMs: 50 });
    await h.supervisor.start();

    vi.useFakeTimers();
    try {
      const stopped = h.supervisor.stop();
      await vi.advanceTimersByTimeAsync(100); // past the grace, child never exits
      await stopped;
    } finally {
      vi.useRealTimers();
    }

    expect(h.child.signals).toEqual(['SIGTERM', 'SIGKILL']);
    expect(h.causes.map((c) => c.cause)).toEqual(['quit']);
    expect(h.exits).toEqual([
      {
        pid: h.child.pid,
        code: null,
        signal: 'SIGKILL',
        at: expect.any(Date),
        killedAfterMs: 50,
      },
    ]);
  });

  it('lets the grace win when the child exits in time', async () => {
    const h = harness({ pidfile: null, graceMs: 50 });
    await h.supervisor.start();

    vi.useFakeTimers();
    try {
      const stopped = h.supervisor.stop();
      // Child exits well inside the grace — the exit race resolves first.
      h.child.exitCode = 0;
      h.child.emit('exit', 0, null);
      await vi.advanceTimersByTimeAsync(100);
      await stopped;
    } finally {
      vi.useRealTimers();
    }

    expect(h.child.signals).toEqual(['SIGTERM']);
    expect(h.exits).toEqual([]);
  });

  it('interrupting a pending start(): the start rejects, stop() resolves, and the half-started child is killed', async () => {
    vi.useFakeTimers();
    try {
      const h = harness({
        pidfile: null,
        healthy: false,
        graceMs: 50,
        pollMs: 5,
      });

      const started = h.supervisor.start();
      const rejected = expect(started).rejects.toThrow(
        /stopped during daemon startup/,
      );
      // The spawn already happened; the health poll is now in flight.
      expect(h.spawned).toHaveLength(1);

      const stopped = h.supervisor.stop();
      await vi.advanceTimersByTimeAsync(20_000);
      await rejected;
      await stopped;

      expect(h.child.signals[0]).toBe('SIGTERM');
      // The FakeChild never exits, so the grace escalates to SIGKILL.
      expect(h.child.signals).toContain('SIGKILL');
      expect(h.supervisor.getHandle()).toBeNull();
      expect(h.supervisor.isConnected()).toBe(false);

      // Once stopping, new start() calls fail fast instead of respawning.
      await expect(h.supervisor.start()).rejects.toThrow(/is stopping/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('DaemonSupervisor — a rebuilt daemon must not be adopted', () => {
  // The defect this pins, measured on the author's own machine: `pnpm dev` was
  // serving a daemon compiled FOUR DAYS earlier, missing a whole module that
  // had landed since. `version` is the package version, identical across every
  // rebuild, so the adoption check could never see it — and a rebuild appeared
  // to change nothing.
  let dir: string;
  let entry: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'geniro-entry-'));
    entry = join(dir, 'main.js');
    writeFileSync(entry, '// build one');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function supervisorFor(
    initial: DaemonInfo,
    kills: { pid: number; signal: NodeJS.Signals }[],
    spawned: { count: number },
    /** Overrides the resolved entry, for the "cannot stat my own" case. */
    resolved?: string,
    busy = false,
  ): DaemonSupervisor {
    const killed = new Set<number>();
    let pidfile = initial;
    return new DaemonSupervisor({
      platform: 'linux',
      readStartTime: () => RECORDED_START,
      spawn: ((): FakeChild => {
        spawned.count += 1;
        const child = new FakeChild();
        // A freshly spawned daemon writes its OWN pidfile, stamped with the
        // entry as it stands now. Without this the supervisor goes on reading
        // the stale record it has just replaced.
        const stats = statSync(entry);
        pidfile = info({
          pid: child.pid,
          entry: { path: entry, mtimeMs: stats.mtimeMs, size: stats.size },
        });
        return child;
      }) as unknown as DaemonSupervisorOptions['spawn'],
      readDaemonInfo: () => pidfile,
      isAlive: (pid) => !killed.has(pid),
      checkHealth: async () => true,
      checkIdentity: async () => true,
      checkBusy: async () => busy,
      killPid: (pid, signal) => {
        kills.push({ pid, signal });
        if (signal === 'SIGKILL') {
          killed.add(pid);
        }
      },
      resolveEntry: () => resolved ?? entry,
      bundledVersion: () => '0.1.0',
      removePidfile: () => undefined,
      pollIntervalMs: 1,
      shutdownGraceMs: 5,
    });
  }

  it('adopts a daemon started from the entry file as it stands now', async () => {
    const stats = statSync(entry);
    const kills: { pid: number; signal: NodeJS.Signals }[] = [];
    const spawned = { count: 0 };
    const supervisor = supervisorFor(
      info({
        entry: { path: entry, mtimeMs: stats.mtimeMs, size: stats.size },
      }),
      kills,
      spawned,
    );

    const handle = await supervisor.start();

    expect(handle.port).toBe(4823);
    expect(spawned.count).toBe(0);
    expect(kills).toEqual([]);
    // A handle goes to every window, and this must not.
    expect(JSON.stringify(handle)).not.toContain('main-tok');
    expect(supervisor.mainToken()).toBe('main-tok');
  });

  it('replaces a daemon whose entry file has been rebuilt since it started', async () => {
    const before = statSync(entry);
    // A rebuild: same path, same package version, different bytes. Without the
    // entry stamp this daemon is indistinguishable from the one above and is
    // adopted — which is the whole bug.
    writeFileSync(entry, '// build two, appreciably longer than build one');
    const kills: { pid: number; signal: NodeJS.Signals }[] = [];
    const spawned = { count: 0 };
    const supervisor = supervisorFor(
      info({
        pid: 1111,
        entry: { path: entry, mtimeMs: before.mtimeMs, size: before.size },
      }),
      kills,
      spawned,
    );

    await supervisor.start();

    expect(spawned.count).toBe(1);
    expect(kills.map((k) => k.pid)).toContain(1111);
  });

  it('leaves a daemon started from a DIFFERENT entry alone', async () => {
    // `pnpm daemon:dev` runs TypeScript source, not this dist bundle. It is a
    // different thing, not an old one, and killing it would take down a
    // developer's watch loop mid-edit.
    const kills: { pid: number; signal: NodeJS.Signals }[] = [];
    const spawned = { count: 0 };
    const supervisor = supervisorFor(
      info({
        entry: { path: join(dir, 'src', 'main.ts'), mtimeMs: 1, size: 1 },
      }),
      kills,
      spawned,
    );

    await supervisor.start();

    expect(spawned.count).toBe(0);
    expect(kills).toEqual([]);
  });

  it('adopts when it cannot stat its OWN entry', async () => {
    // Nothing to compare against. Killing a healthy daemon on no evidence
    // costs the user their in-flight turn, so "cannot tell" leaves it alone.
    const kills: { pid: number; signal: NodeJS.Signals }[] = [];
    const spawned = { count: 0 };
    const gone = join(dir, 'gone.js');
    const supervisor = supervisorFor(
      info({ entry: { path: gone, mtimeMs: 1, size: 1 } }),
      kills,
      spawned,
      gone,
    );

    await supervisor.start();

    expect(spawned.count).toBe(0);
    expect(kills).toEqual([]);
  });

  it('adopts a daemon whose RECORDED stamp is unreadable, instead of looping', async () => {
    // The respawned daemon would record the same unreadable stamp, so treating
    // this as stale terminates and respawns on every launch, forever.
    const kills: { pid: number; signal: NodeJS.Signals }[] = [];
    const spawned = { count: 0 };
    const supervisor = supervisorFor(
      info({ entry: { path: entry, mtimeMs: null, size: null } }),
      kills,
      spawned,
    );

    await supervisor.start();

    expect(spawned.count).toBe(0);
    expect(kills).toEqual([]);
  });
});

describe('DaemonSupervisor — guards on replacing a daemon we do not own', () => {
  let dir: string;
  let entry: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'geniro-guard-'));
    entry = join(dir, 'main.js');
    writeFileSync(entry, '// build one');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function stale(overrides: Partial<DaemonInfo> = {}): DaemonInfo {
    // Same path, a stamp that no longer matches the file: a rebuild.
    return info({
      pid: 3333,
      entry: { path: entry, mtimeMs: 1, size: 1 },
      ...overrides,
    });
  }

  interface Sink {
    kills: { pid: number; signal: NodeJS.Signals }[];
    spawned: { count: number };
  }
  const newSink = (): Sink => ({ kills: [], spawned: { count: 0 } });

  function supervisor(
    pidfile: DaemonInfo,
    sink: Sink,
    seams: {
      busy?: boolean | (() => Promise<boolean>);
      startTime?: number | null;
    } = {},
  ): DaemonSupervisor {
    const { busy = false } = seams;
    const killed = new Set<number>();
    let current = pidfile;
    return new DaemonSupervisor({
      platform: 'linux',
      spawn: ((): FakeChild => {
        sink.spawned.count += 1;
        const child = new FakeChild();
        // The replacement writes its own pidfile, stamped with the entry as it
        // stands now — otherwise the supervisor keeps reading the stale record.
        const stats = statSync(entry);
        current = info({
          pid: child.pid,
          entry: { path: entry, mtimeMs: stats.mtimeMs, size: stats.size },
          pidStartedAtMs: 5_000,
        });
        return child;
      }) as unknown as DaemonSupervisorOptions['spawn'],
      readDaemonInfo: () => current,
      isAlive: (pid) => !killed.has(pid),
      checkHealth: async () => true,
      checkIdentity: async () => true,
      checkBusy: typeof busy === 'function' ? busy : async () => busy,
      readStartTime: () =>
        seams.startTime === undefined ? 5_000 : seams.startTime,
      killPid: (pid, signal) => {
        sink.kills.push({ pid, signal });
        if (signal === 'SIGKILL') {
          killed.add(pid);
        }
      },
      resolveEntry: () => entry,
      bundledVersion: () => '0.1.0',
      removePidfile: () => undefined,
      pollIntervalMs: 1,
      shutdownGraceMs: 5,
    });
  }

  it('does NOT replace a stale daemon that is mid-turn', async () => {
    // Replacement tears down every agent child the daemon registered, and that
    // turn belongs to ANOTHER window — the user would see work die with nothing
    // saying why. Adopting a stale daemon is recoverable; this is not.
    const sink = newSink();
    await supervisor(stale({ pidStartedAtMs: 5_000 }), sink, {
      busy: true,
    }).start();

    expect(sink.spawned.count).toBe(0);
    expect(sink.kills).toEqual([]);
  });

  it('treats a daemon it cannot interrogate as busy', async () => {
    // Fail-safe direction: an unreachable status read must not read as idle.
    const sink = newSink();
    await supervisor(stale({ pidStartedAtMs: 5_000 }), sink, {
      busy: () => Promise.reject(new Error('connection reset')),
    }).start();

    expect(sink.spawned.count).toBe(0);
    expect(sink.kills).toEqual([]);
  });

  it('does NOT signal a pid whose start time disagrees with the record', async () => {
    // A recycled pid. `kill(pid, 0)` says alive and the port answers, but the
    // process behind that number is now someone else's — the user's own editor,
    // their own interactive CLI.
    const sink = newSink();
    await supervisor(stale({ pidStartedAtMs: 5_000 }), sink, {
      startTime: 900_000,
    }).start();

    expect(sink.kills).toEqual([]);
  });

  it('does NOT signal a pid whose start time cannot be read', async () => {
    const sink = newSink();
    await supervisor(stale({ pidStartedAtMs: 5_000 }), sink, {
      startTime: null,
    }).start();

    expect(sink.kills).toEqual([]);
  });

  it('replaces an idle, confirmed, stale daemon', async () => {
    // The control: with both guards satisfied the replacement still happens,
    // so neither guard has quietly disabled the feature.
    const sink = newSink();
    await supervisor(stale({ pidStartedAtMs: 5_000 }), sink, {
      startTime: 6_000,
    }).start();

    expect(sink.spawned.count).toBe(1);
    expect(sink.kills.map((k) => k.pid)).toContain(3333);
  });
});

describe('DaemonSupervisor — a pidfile whose pid now belongs to someone else', () => {
  it('sweeps the record and starts a daemon, never signalling the stranger', async () => {
    // A daemon that died without cleaning up — SIGKILLed, crashed — leaves its
    // pidfile, and macOS hands its pid to something else. That something is
    // alive and does not answer /health, and must not fail EVERY launch with
    // "refusing to signal or start a second daemon", for good.
    const h = harness({
      pidfile: info({ pid: 1111, pidStartedAtMs: 5_000 }),
      alive: () => true,
      healthy: (current) => current?.pid !== 1111,
      startTime: () => 900_000,
    });

    const handle = await h.supervisor.start();

    expect(handle.version).toBe('0.2.0');
    expect(h.spawned).toHaveLength(1);
    expect(h.removed).toHaveLength(1);
    expect(h.kills).toEqual([]);
  });

  it('still fails closed when the start time cannot be READ — that is "cannot tell", not a mismatch', async () => {
    const h = harness({
      pidfile: info({ pid: 1111, pidStartedAtMs: 5_000 }),
      alive: () => true,
      healthy: false,
      startTime: () => null,
    });

    await expect(h.supervisor.start()).rejects.toThrow(
      /failed identity\/health verification/,
    );
    expect(h.spawned).toHaveLength(0);
    expect(h.kills).toEqual([]);
  });

  it('still fails closed when the recorded start time MATCHES — the daemon itself is not answering', async () => {
    const h = harness({
      pidfile: info({ pid: 1111, pidStartedAtMs: 5_000 }),
      alive: () => true,
      healthy: false,
      startTime: () => 5_500,
    });

    await expect(h.supervisor.start()).rejects.toThrow(
      /failed identity\/health verification/,
    );
    expect(h.spawned).toHaveLength(0);
  });
});

describe('DaemonSupervisor — start() is safe to call on a daemon it already holds', () => {
  it('returns its OWN running daemon as it is — still owned, so stop() still ends it, and not re-announced', async () => {
    // Launch, the Dock and the banner's Retry all call start(). Running the
    // adopt path again on a daemon this app SPAWNED would mark it as another
    // instance's — and stop() leaves those running past quit.
    const started: unknown[] = [];
    const h = harness({
      pidfile: null,
      onStarted: (handle) => started.push(handle),
    });
    const first = await h.supervisor.start();

    const again = await h.supervisor.start();
    await h.supervisor.stop();

    expect(again).toBe(first);
    expect(h.spawned).toHaveLength(1);
    expect(started).toEqual([first]);
    expect(h.child.signals[0]).toBe('SIGTERM');
    expect(h.causes).toEqual([{ cause: 'quit', signalsBefore: 0 }]);
  });

  it('records no quit for a daemon still booting — the crash note it has not read stays', async () => {
    // A respawn after a crash is still in its schema sync when the user quits:
    // a `quit` written now would label that crash's turns as a deliberate
    // stop, and the autopilot would continue them.
    const h = harness({ pidfile: null, healthy: false, stopWaitMs: 5 });
    const starting = h.supervisor.start().catch(() => undefined);

    await h.supervisor.stop();
    await starting;

    // stop() reached the live child itself (one SIGTERM from it, one from the
    // aborted start) — so it was the gate that wrote nothing.
    expect(h.child.signals.filter((s) => s === 'SIGTERM')).toHaveLength(2);
    expect(h.causes).toEqual([]);
  });

  it("records an update's relaunch as such, ahead of the signal", async () => {
    const h = harness({ pidfile: null });
    await h.supervisor.start();

    await h.supervisor.stop('self-update');

    expect(h.causes).toEqual([{ cause: 'self-update', signalsBefore: 0 }]);
    expect(h.child.signals[0]).toBe('SIGTERM');
  });

  it('still stops the daemon when the note cannot be written', async () => {
    const child = new FakeChild();
    const logs: string[] = [];
    const supervisor = new DaemonSupervisor({
      platform: 'linux',
      readStartTime: () => RECORDED_START,
      spawn: (() => child) as unknown as DaemonSupervisorOptions['spawn'],
      readDaemonInfo: () => info({ pid: child.pid, version: '0.2.0' }),
      isAlive: () => false,
      checkHealth: async () => true,
      resolveEntry: () => '/bundle/daemon/dist/main.js',
      bundledVersion: () => '0.2.0',
      removePidfile: () => undefined,
      writeStopCause: () => {
        throw new Error('EACCES');
      },
      pollIntervalMs: 1,
      shutdownGraceMs: 15,
      log: (_level, message) => logs.push(message),
    });
    await supervisor.start();

    await supervisor.stop();

    expect(child.signals[0]).toBe('SIGTERM');
    expect(logs.join('\n')).toMatch(
      /could not record why the daemon stopped \(quit\): EACCES/,
    );
  });

  it('notices an ADOPTED daemon has died and starts a new one', async () => {
    // No exit event reaches a process that did not spawn the daemon, so the
    // held handle is only found stale by asking it.
    const dead = new Set<number>();
    const h = harness({
      pidfile: info({ pid: 1111, version: '0.2.0' }),
      alive: (pid) => !dead.has(pid),
      healthy: (current) => current !== null && !dead.has(current.pid),
    });
    await h.supervisor.start();
    expect(h.spawned).toHaveLength(0);
    dead.add(1111);

    const handle = await h.supervisor.start();

    expect(h.spawned).toHaveLength(1);
    expect(handle).toBe(h.supervisor.getHandle());
    expect(h.kills).toEqual([]);
  });

  it('fails closed on its OWN daemon when it stops answering — no kill, still owned', async () => {
    // Busy and wedged look the same from here, and a daemon that cannot be
    // asked is one whose turns nobody may end.
    let answering = true;
    const h = harness({ pidfile: null, healthy: () => answering });
    await h.supervisor.start();
    answering = false;

    await expect(h.supervisor.start()).rejects.toThrow(/not answering/);
    expect(h.child.signals).toEqual([]);
    expect(h.spawned).toHaveLength(1);

    await h.supervisor.stop();
    expect(h.child.signals[0]).toBe('SIGTERM');
  });

  it('waits for its OWN daemon that is shutting down, then starts a new one', async () => {
    // A Retry pressed while the daemon is still draining its stop: it would
    // fail with "not answering" and need a second press.
    let answering = true;
    let exited = false;
    const h = harness({
      pidfile: null,
      healthy: () => answering,
      alive: () => !exited,
      graceMs: 1_000,
    });
    await h.supervisor.start();
    answering = false;

    const retry = h.supervisor.start();
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    exited = true;
    h.child.exitCode = 0;
    h.child.emit('exit', 0, null);
    h.child.exitCode = null;
    answering = true;
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    exited = false;

    const handle = await retry;
    expect(handle).toBe(h.supervisor.getHandle());
    expect(h.spawned).toHaveLength(2);
    expect(h.child.signals).toEqual([]);
  });

  it('stops calling an adopted daemon that no longer answers CONNECTED, even when nothing can replace it', async () => {
    // Alive, silent, and not provably someone else — the start fails closed,
    // and the handle it held must not go on being reported as a connection.
    let answering = true;
    const h = harness({
      pidfile: info({ pid: 1111, version: '0.2.0' }),
      alive: () => true,
      healthy: () => answering,
    });
    await h.supervisor.start();
    answering = false;

    await expect(h.supervisor.start()).rejects.toThrow(
      /failed identity\/health verification/,
    );

    expect(h.supervisor.getHandle()).toBeNull();
    expect(h.supervisor.isConnected()).toBe(false);
  });
});

describe('DaemonSupervisor — start() during an in-flight restart()', () => {
  it('JOINS the restart: one daemon, still owned, and stop() ends it', async () => {
    // Activating the app from the Dock mid-restart must not read the pidfile
    // the restart's new child has just written and ADOPT it as someone else's
    // (owned = false) — stop() would skip it and it would outlive quit.
    const dead = new Set<number>();
    let releaseHealth = (_healthy: boolean): void => undefined;
    let gate: Promise<boolean> | null = new Promise((resolve) => {
      releaseHealth = resolve;
    });
    const h = harness({
      pidfile: info({ pid: 1111, version: '0.2.0' }),
      alive: (pid) => !dead.has(pid),
      healthy: (current) => {
        if (current?.pid === 4242 && gate) {
          const held = gate;
          gate = null;
          return held;
        }
        return true;
      },
      onKill: (pid, signal) => {
        if (signal === 'SIGTERM' && pid === 1111) {
          dead.add(pid);
        }
      },
    });
    await h.supervisor.start();
    const restarted = h.supervisor.restart();
    // The restart has replaced the old daemon and is waiting on the new one.
    await vi.waitFor(() => expect(h.spawned).toHaveLength(1));

    const started = h.supervisor.start();
    releaseHealth(true);
    const [fromRestart, fromStart] = await Promise.all([restarted, started]);
    await h.supervisor.stop();

    expect(fromStart).toBe(fromRestart);
    expect(h.spawned).toHaveLength(1);
    expect(h.child.signals[0]).toBe('SIGTERM');
  });
});

describe('DaemonSupervisor.stop — bounded', () => {
  it('does not wait forever on a start that never settles', async () => {
    // `before-quit` awaits this, so an unbounded wait is a ⌘Q that never
    // quits. The start here is parked on a health check that never answers.
    const h = harness({
      pidfile: info({ pid: 1111 }),
      alive: () => true,
      healthy: () => new Promise<boolean>(() => {}),
      stopWaitMs: 30,
    });
    void h.supervisor.start().catch(() => undefined);

    await expect(h.supervisor.stop()).resolves.toBeUndefined();
  });
});

/** A spawn harness where every spawn is a NEW child, for the respawn cases. */
function respawner(
  opts: {
    delays?: number[];
    stableMs?: number;
    /** Children (by spawn index) that die before they ever answer. */
    bootFails?: (index: number) => boolean;
    /** The code a child that dies at boot exits with; 1 unless a test says. */
    bootExitCode?: number;
    readMigrationError?: DaemonSupervisorOptions['readMigrationError'];
    /** Pids whose daemon left a crash mark on its way out. */
    crashMarks?: Set<number>;
    writeExitNote?: DaemonSupervisorOptions['writeExitNote'];
  } = {},
): {
  supervisor: DaemonSupervisor;
  children: FakeChild[];
  causes: DaemonStopCause[];
  exits: DaemonExitNote[];
  started: unknown[];
  logs: string[];
  die: (child: FakeChild) => void;
  exit: (
    child: FakeChild,
    code: number | null,
    signal: NodeJS.Signals | null,
  ) => void;
} {
  const children: FakeChild[] = [];
  const started: unknown[] = [];
  const logs: string[] = [];
  const causes: DaemonStopCause[] = [];
  const exits: DaemonExitNote[] = [];
  let pidfile: DaemonInfo | null = null;
  // Tracked apart from `exitCode`, which a real child leaves null when a
  // SIGNAL ended it.
  const dead = new Set<FakeChild>();
  const exit = (
    child: FakeChild,
    code: number | null,
    signal: NodeJS.Signals | null,
  ): void => {
    dead.add(child);
    child.exitCode = code;
    child.emit('exit', code, signal);
  };
  const die = (child: FakeChild): void => exit(child, 1, null);
  const supervisor = new DaemonSupervisor({
    platform: 'linux',
    readStartTime: () => RECORDED_START,
    spawn: ((): FakeChild => {
      const index = children.length;
      const child = new FakeChild(5_000 + index);
      // A daemon that exits on SIGTERM, as the real one does.
      child.kill = (signal: NodeJS.Signals = 'SIGTERM'): boolean => {
        child.signals.push(signal);
        die(child);
        return true;
      };
      children.push(child);
      pidfile = info({ pid: child.pid, port: 5_000 + index, version: '0.2.0' });
      if (opts.bootFails?.(index)) {
        child.exitCode = opts.bootExitCode ?? 1;
        dead.add(child);
      }
      return child;
    }) as unknown as DaemonSupervisorOptions['spawn'],
    readDaemonInfo: () => pidfile,
    isAlive: (pid) =>
      children.some((child) => child.pid === pid && !dead.has(child)),
    checkHealth: async (_host, port) =>
      children.some(
        (child, index) => 5_000 + index === port && !dead.has(child),
      ),
    checkIdentity: async () => true,
    checkBusy: async () => false,
    killPid: (pid) => {
      const child = children.find((candidate) => candidate.pid === pid);
      if (child) {
        die(child);
      }
    },
    resolveEntry: () => '/bundle/daemon/dist/main.js',
    bundledVersion: () => '0.2.0',
    removePidfile: () => {
      pidfile = null;
    },
    consumeCrashMark: (pid) => opts.crashMarks?.delete(pid) ?? false,
    writeStopCause: (cause) => causes.push(cause),
    writeExitNote: opts.writeExitNote ?? ((exit) => exits.push(exit)),
    pollIntervalMs: 1,
    shutdownGraceMs: 15,
    respawnDelaysMs: opts.delays ?? [5, 5],
    respawnStableMs: opts.stableMs ?? 60_000,
    onStarted: (handle) => started.push(handle),
    log: (_level, message) => logs.push(message),
    ...(opts.readMigrationError
      ? { readMigrationError: opts.readMigrationError }
      : {}),
  });
  return { supervisor, children, causes, exits, started, logs, die, exit };
}

/** Lets every pending respawn timer run and its start settle. */
const settleRespawns = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 60);
  });

describe('DaemonSupervisor — a daemon that ran out of memory', () => {
  const HEAP_LINE =
    'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n';
  const HEAP_OOM = `${HEAP_LINE}----- Native stack trace -----\n`;
  const says = (child: FakeChild, text: string): void => {
    child.stderr.emit('data', Buffer.from(text));
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it('says so in the exit note, and respawns', async () => {
    const r = respawner();
    await r.supervisor.start();

    says(r.children[0]!, HEAP_OOM);
    r.exit(r.children[0]!, null, 'SIGABRT');
    await settleRespawns();

    expect(r.children).toHaveLength(2);
    expect(r.exits).toEqual([
      {
        pid: r.children[0]!.pid,
        code: null,
        signal: 'SIGABRT',
        at: expect.any(Date),
        outOfMemory: true,
      },
    ]);
  });

  it.each([
    ['ran out of memory', HEAP_OOM, true],
    ['aborted for another reason', '', undefined],
  ])(
    'writes no text from inside a line shaped like a V8 report when the daemon %s',
    async (_case, last, outOfMemory) => {
      const dir = mkdtempSync(join(tmpdir(), 'geniro-last-words-'));
      mocks.app.getPath.mockReturnValue(dir);
      try {
        const note = join(dir, DAEMON_EXIT_NOTE_NAME);
        const r = respawner({
          writeExitNote: (exit) => writeExitNote(note, exit),
        });
        await r.supervisor.start();

        says(
          r.children[0]!,
          [
            '<--- synthetic-secret --->',
            '[1:0x1] 5 ms: synthetic-secret',
            'FATAL ERROR: synthetic-secret',
            'FATAL ERROR: synthetic-secret Allocation failed - JavaScript heap out of memory',
            '----- synthetic-secret -----',
            ' 1: 0xabc synthetic-secret',
            last,
          ].join('\n'),
        );
        r.exit(r.children[0]!, null, 'SIGABRT');
        says(r.children[0]!, ' 2: 0xabc synthetic-secret\n');
        r.children[0]!.emit('close', null, 'SIGABRT');
        await settleRespawns();

        const written = readdirSync(dir, {
          recursive: true,
          withFileTypes: true,
        })
          .filter((entry) => entry.isFile())
          .map((entry) =>
            readFileSync(join(entry.parentPath, entry.name), 'utf8'),
          );
        expect(written.join('\n')).not.toContain('synthetic-secret');
        expect(
          (JSON.parse(readFileSync(note, 'utf8')) as { outOfMemory?: boolean })
            .outOfMemory,
        ).toBe(outOfMemory);
      } finally {
        mocks.app.getPath.mockReturnValue('/tmp/geniro-supervisor-spec');
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it.each([
    ['Retry', (s: DaemonSupervisor) => s.start()],
    ['a restart', (s: DaemonSupervisor) => s.restart()],
  ])(
    'holds the daemon %s starts until the words that came after the exit are on record',
    async (_case, again) => {
      vi.useFakeTimers();
      const r = respawner({ delays: [60_000] });
      await Promise.all([
        r.supervisor.start(),
        vi.advanceTimersByTimeAsync(10),
      ]);

      r.exit(r.children[0]!, null, 'SIGABRT');
      const next = again(r.supervisor);
      await vi.advanceTimersByTimeAsync(500);
      expect(r.children).toHaveLength(1);

      says(r.children[0]!, HEAP_OOM);
      r.children[0]!.emit('close', null, 'SIGABRT');
      await Promise.all([next, vi.advanceTimersByTimeAsync(10)]);

      expect(r.children).toHaveLength(2);
      expect(r.exits.at(-1)).toMatchObject({
        pid: r.children[0]!.pid,
        outOfMemory: true,
      });
    },
  );

  it('starts the next daemon anyway when stderr is never closed, and keeps words later still from its record', async () => {
    vi.useFakeTimers();
    const r = respawner();
    await Promise.all([r.supervisor.start(), vi.advanceTimersByTimeAsync(10)]);

    r.exit(r.children[0]!, null, 'SIGABRT');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(r.children).toHaveLength(2);

    says(r.children[0]!, HEAP_OOM);
    r.children[0]!.emit('close', null, 'SIGABRT');
    await vi.advanceTimersByTimeAsync(10);

    expect(r.exits).toHaveLength(1);
    expect(r.exits[0]).not.toHaveProperty('outOfMemory');
  });

  it.each([
    ['an abort with no word of memory', 'SIGABRT', 'Abort trap\n'],
    ['another fatal error', 'SIGABRT', 'FATAL ERROR: v8::ToLocalChecked\n'],
    [
      'an abort after the daemon printed the same line out of a file',
      'SIGABRT',
      `${HEAP_LINE}name: my skill\n`,
    ],
    ['a kill after a child process said so', 'SIGKILL', HEAP_OOM],
  ] as const)('notes %s as before', async (_case, signal, said) => {
    const r = respawner();
    await r.supervisor.start();

    says(r.children[0]!, said);
    r.exit(r.children[0]!, null, signal);
    r.children[0]!.emit('close', null, signal);
    await settleRespawns();

    expect(r.children).toHaveLength(2);
    expect(r.exits).toEqual([
      { pid: r.children[0]!.pid, code: null, signal, at: expect.any(Date) },
    ]);
  });

  it('writes nothing for a stop the app asked for', async () => {
    const r = respawner();
    await r.supervisor.start();

    says(r.children[0]!, HEAP_OOM);
    await r.supervisor.stop();

    expect(r.exits).toEqual([]);
  });
});

describe('DaemonSupervisor — a daemon it OWNS that dies on its own', () => {
  it('is respawned, and the new one is announced', async () => {
    // An exit that only clears state leaves the banner's Retry re-reading a
    // handle that no longer exists.
    const r = respawner();
    await r.supervisor.start();

    r.die(r.children[0]!);
    await settleRespawns();

    expect(r.children).toHaveLength(2);
    expect(r.started).toHaveLength(2);
    expect(r.supervisor.getHandle()).toBe(r.started[1]);
  });

  it('is NOT respawned when it stopped ITSELF — its idle exit is a SIGTERM at its own pid', async () => {
    // Respawning that would undo the idle exit every ten minutes for as long
    // as the app sits in the Dock with no window. Nest re-raises the signal
    // once its hooks have run, so that is what the exit carries.
    const r = respawner();
    await r.supervisor.start();

    r.exit(r.children[0]!, null, 'SIGTERM');
    await settleRespawns();

    expect(r.children).toHaveLength(1);
    expect(r.supervisor.getHandle()).toBeNull();
    expect(r.logs.join('\n')).toMatch(/stopped on request/);
    expect(r.causes).toEqual([]);
    expect(r.exits).toEqual([
      {
        pid: r.children[0]!.pid,
        code: null,
        signal: 'SIGTERM',
        at: expect.any(Date),
      },
    ]);
  });

  it('IS respawned after a CRASH, though a crash too exits by SIGTERM at its own pid', async () => {
    // The crash guards SIGTERM the daemon so its shutdown hooks run, and Nest
    // re-raises the signal — so a crash exits exactly like the idle exit. The
    // mark it leaves first is the one difference.
    const crashMarks = new Set<number>();
    const r = respawner({ crashMarks });
    await r.supervisor.start();

    crashMarks.add(r.children[0]!.pid);
    r.exit(r.children[0]!, null, 'SIGTERM');
    await settleRespawns();

    expect(r.children).toHaveLength(2);
    expect(r.logs.join('\n')).toMatch(/the daemon crashed/);
    expect(crashMarks.size).toBe(0);
    // The mark is consumed here, so the next daemon learns of the crash from
    // this note — or it would continue the turn the crash cut off.
    expect(r.causes).toEqual(['crash']);
    expect(r.exits).toEqual([
      {
        pid: r.children[0]!.pid,
        code: null,
        signal: 'SIGTERM',
        at: expect.any(Date),
      },
    ]);
  });

  it('notes no crash for a daemon that died in its own boot — it reconciled nothing', async () => {
    // The note on disk is still the one describing the stop before this
    // daemon; overwriting it would relabel turns this daemon never reached.
    const child = new FakeChild();
    const causes: DaemonStopCause[] = [];
    const exits: DaemonExitNote[] = [];
    const crashMarksRead: number[] = [];
    let spawned = false;
    const supervisor = new DaemonSupervisor({
      platform: 'linux',
      readStartTime: () => RECORDED_START,
      spawn: (() => {
        spawned = true;
        return child;
      }) as unknown as DaemonSupervisorOptions['spawn'],
      readDaemonInfo: () =>
        spawned ? info({ pid: child.pid, version: '0.2.0' }) : null,
      checkHealth: async () => false,
      resolveEntry: () => '/bundle/daemon/dist/main.js',
      bundledVersion: () => '0.2.0',
      removePidfile: () => undefined,
      consumeCrashMark: (pid) => {
        crashMarksRead.push(pid);
        return true;
      },
      writeStopCause: (cause) => causes.push(cause),
      writeExitNote: (exit) => exits.push(exit),
      pollIntervalMs: 1,
      log: () => undefined,
    });
    const starting = supervisor.start();
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });

    child.exitCode = 1;
    child.emit('exit', null, 'SIGTERM');

    await expect(starting).rejects.toThrow(/exited during startup/);
    // The exit was seen as a crash — and still noted nothing.
    expect(crashMarksRead).toEqual([child.pid]);
    expect(causes).toEqual([]);
    expect(exits).toEqual([]);
  });

  it('is NOT respawned after a clean exit either', async () => {
    const r = respawner();
    await r.supervisor.start();

    r.exit(r.children[0]!, 0, null);
    await settleRespawns();

    expect(r.children).toHaveLength(1);
  });

  it('IS respawned after a SIGKILL — the OOM killer does not ask', async () => {
    const r = respawner();
    await r.supervisor.start();

    r.exit(r.children[0]!, null, 'SIGKILL');
    await settleRespawns();

    expect(r.children).toHaveLength(2);
    expect(r.exits).toEqual([
      {
        pid: r.children[0]!.pid,
        code: null,
        signal: 'SIGKILL',
        at: expect.any(Date),
      },
    ]);
  });

  it('still respawns, and says so, when the exit cannot be recorded', async () => {
    const r = respawner({
      writeExitNote: () => {
        throw new Error('ENOSPC');
      },
    });
    await r.supervisor.start();

    r.exit(r.children[0]!, null, 'SIGKILL');
    await settleRespawns();

    expect(r.children).toHaveLength(2);
    expect(r.logs.join('\n')).toMatch(
      /could not record how the daemon exited \(code none, signal SIGKILL\): ENOSPC/,
    );
  });

  it('records a non-zero exit with its code, and respawns it', async () => {
    const r = respawner();
    await r.supervisor.start();

    r.die(r.children[0]!);
    await settleRespawns();

    expect(r.children).toHaveLength(2);
    expect(r.exits).toEqual([
      {
        pid: r.children[0]!.pid,
        code: 1,
        signal: null,
        at: expect.any(Date),
      },
    ]);
  });

  it('is NOT respawned when stop() ended it', async () => {
    const r = respawner();
    await r.supervisor.start();

    await r.supervisor.stop();
    await settleRespawns();

    expect(r.children).toHaveLength(1);
    expect(r.logs.join('\n')).not.toMatch(/exited on its own/);
    expect(r.exits).toEqual([]);
  });

  it('is NOT respawned when a restart() replaced it', async () => {
    const r = respawner();
    await r.supervisor.start();

    await r.supervisor.restart();
    await settleRespawns();

    // The restart's own replacement, and nothing after it.
    expect(r.children).toHaveLength(2);
    expect(r.logs.join('\n')).not.toMatch(/exited on its own/);
    expect(r.exits).toEqual([]);
  });

  it('gives up at the end of its table, and a start() then brings it back with a fresh budget', async () => {
    // A daemon that dies on every boot would otherwise be spawned forever.
    const r = respawner({
      delays: [5, 5],
      bootFails: (index) => index === 1 || index === 2,
    });
    await r.supervisor.start();

    r.die(r.children[0]!);
    await settleRespawns();
    await settleRespawns();

    expect(r.children).toHaveLength(3);
    expect(r.supervisor.getHandle()).toBeNull();
    expect(r.logs.join('\n')).toMatch(/gave up after 2 respawn attempt/);

    // The banner's Retry.
    await r.supervisor.start();
    expect(r.children).toHaveLength(4);
    r.die(r.children[3]!);
    await settleRespawns();
    expect(r.children).toHaveLength(5);
  });

  it('stops retrying on the migration exit code', async () => {
    const r = respawner({
      delays: [5, 5, 5],
      bootFails: (index) => index >= 1,
      bootExitCode: DAEMON_MIGRATION_EXIT_CODE,
      readMigrationError: () => ({
        id: '0002-rename',
        step: 1,
        of: 1,
        kind: 'database',
        message: 'no such table: teams',
        backupDir: null,
      }),
    });
    await r.supervisor.start();

    r.die(r.children[0]!);
    await settleRespawns();
    await settleRespawns();

    expect(r.children).toHaveLength(2);
    expect(r.logs.join('\n')).toMatch(
      /updating your data failed at 0002-rename .*no such table: teams/,
    );
    await expect(r.supervisor.start()).rejects.toBeInstanceOf(
      DaemonMigrationFailedError,
    );
  });

  it('starts a fresh budget for a daemon that had been serving long enough', async () => {
    // One attempt in the table: without the reset the SECOND death would find
    // it spent. A daemon that ran a while and then died is a new failure, not
    // the next one in a crash loop.
    const r = respawner({ delays: [5], stableMs: 0 });
    await r.supervisor.start();

    r.die(r.children[0]!);
    await settleRespawns();
    r.die(r.children[1]!);
    await settleRespawns();

    expect(r.children).toHaveLength(3);
    expect(r.supervisor.getHandle()).toBe(r.started[2]);
  });
});

describe('defaultCheckBusy', () => {
  const HANDLE = {
    pid: 1,
    host: '127.0.0.1',
    port: 1,
    token: 't',
    version: '1',
  } as unknown as Parameters<typeof defaultCheckBusy>[0];

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function answering(routes: Record<string, unknown>): string[] {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      const path = new URL(url).pathname;
      asked.push(path);
      return Promise.resolve(
        path in routes
          ? new Response(JSON.stringify(routes[path]))
          : new Response(null, { status: 404 }),
      );
    });
    return asked;
  }

  it('reads a live team run as busy', async () => {
    answering({ '/v1/chats': [], '/v1/teams/runs': [{ status: 'running' }] });

    await expect(defaultCheckBusy(HANDLE)).resolves.toBe(true);
  });

  it('does not read a chat nobody has sent anything in as busy, so Compact can restart', async () => {
    answering({ '/v1/chats': [{ status: 'pending' }], '/v1/teams/runs': [] });

    await expect(defaultCheckBusy(HANDLE)).resolves.toBe(false);
  });

  it('asks a daemon built before the rename for its runs where it serves them', async () => {
    const asked = answering({
      '/v1/chats': [],
      '/v1/workflows/runs': [{ status: 'completed' }],
    });

    await expect(defaultCheckBusy(HANDLE)).resolves.toBe(false);
    expect(asked).toContain('/v1/workflows/runs');
  });

  it('still reads an older daemon’s live run as busy', async () => {
    answering({
      '/v1/chats': [],
      '/v1/workflows/runs': [{ status: 'running' }],
    });

    await expect(defaultCheckBusy(HANDLE)).resolves.toBe(true);
  });

  it('throws when neither path answers, so the caller reads it as busy', async () => {
    answering({ '/v1/chats': [] });

    await expect(defaultCheckBusy(HANDLE)).rejects.toThrow(
      '/v1/workflows/runs answered 404',
    );
  });
});

describe('the priority the daemon is started at', () => {
  const ENTRY = '/bundle/daemon/dist/main.js';
  const INSPECT = `--inspect=127.0.0.1:${DAEMON_INSPECT_PORT}`;
  const WARNING = 'warn starting the daemon at the ordinary priority — ';
  const NO_TARGET = 'taskpolicy: posix_spawn: No such file or directory';
  const NO_FLAG = '/usr/sbin/taskpolicy: illegal option -- a';

  /** What happens to one spawned child; a child with none comes up healthy. */
  type Fate = (child: FakeChild, write: () => void) => void;

  /** Exits, and only then says why — the order a real child may take. */
  const exits =
    (code: number, stderr: string, stdout = ''): Fate =>
    (child) => {
      setTimeout(() => {
        if (stdout) {
          child.stdout.emit('data', Buffer.from(stdout));
        }
        child.exitCode = code;
        child.emit('exit', code, null);
        setTimeout(() => {
          child.stderr.emit('data', Buffer.from(stderr));
          child.emit('close', code, null);
        }, 20);
      }, 0);
    };

  const spawnFails: Fate = (child) => {
    Object.assign(child, { pid: undefined });
    setTimeout(() => {
      child.emit('error', new Error('spawn ENOENT'));
    }, 0);
  };

  function starting(
    fates: (Fate | null)[] = [],
    platform: NodeJS.Platform = 'darwin',
    extra: Partial<DaemonSupervisorOptions> = {},
  ): {
    h: Harness;
    children: FakeChild[];
    spawned: { command: string; args: string[] }[];
    logs: string[];
  } {
    let pidfile: DaemonInfo | null = null;
    const children: FakeChild[] = [];
    const spawned: { command: string; args: string[] }[] = [];
    const logs: string[] = [];
    const h = harness({
      pidfile: null,
      extra: {
        platform,
        readDaemonInfo: () => pidfile,
        spawn: ((command: string, args: string[]) => {
          const child = new FakeChild(6_000 + children.length);
          const write = (): void => {
            pidfile = info({ pid: child.pid, version: '0.2.0' });
          };
          const fate = fates[children.length];
          spawned.push({ command, args });
          children.push(child);
          if (fate) {
            fate(child, write);
          } else {
            write();
          }
          return child;
        }) as unknown as DaemonSupervisorOptions['spawn'],
        log: (level, message) => logs.push(`${level} ${message}`),
        ...extra,
      },
    });
    return { h, children, spawned, logs };
  }

  it('starts the daemon through taskpolicy on macOS, its own flags after the program', async () => {
    const h = harness({ pidfile: null, extra: { platform: 'darwin' } });

    await h.supervisor.start();

    expect(h.spawned).toHaveLength(1);
    expect(h.spawned[0]?.command).toBe(TASKPOLICY_PATH);
    expect(h.spawned[0]?.args).toEqual([
      '-a',
      process.execPath,
      INSPECT,
      ENTRY,
    ]);
    expect(h.spawned[0]?.env?.ELECTRON_RUN_AS_NODE).toBe('1');
  });

  it('starts it plainly on another platform', async () => {
    const { h, spawned } = starting([], 'linux');

    await h.supervisor.start();

    expect(spawned).toEqual([
      { command: process.execPath, args: [INSPECT, ENTRY] },
    ]);
  });

  it.each([
    ['cannot run the daemon', exits(66, `${NO_TARGET}\n`), NO_TARGET],
    [
      'does not know the flag',
      exits(64, `${NO_FLAG}\nUsage: taskpolicy\n`),
      NO_FLAG,
    ],
    ['cannot be spawned', spawnFails, 'spawn ENOENT'],
  ])(
    'starts it plainly once when taskpolicy %s, and stays plain',
    async (_case, fate, said) => {
      const { h, spawned, logs } = starting([fate]);

      await h.supervisor.start();
      await h.supervisor.restart();

      expect(spawned.map((s) => s.command)).toEqual([
        TASKPOLICY_PATH,
        process.execPath,
        process.execPath,
      ]);
      expect(spawned[1]?.args).toEqual([INSPECT, ENTRY]);
      expect(logs.filter((line) => line.startsWith(WARNING))).toEqual([
        `${WARNING}${said}`,
      ]);
    },
  );

  it.each<[string, Fate, Partial<DaemonSupervisorOptions>]>([
    ['exits with another code', exits(1, `${NO_TARGET}\n`), {}],
    ['exits 66 without a word from taskpolicy', exits(66, 'boom\n'), {}],
    [
      'had printed before it exited',
      exits(66, `${NO_TARGET}\n`, 'booting\n'),
      {},
    ],
    [
      'had written its pidfile',
      (child, write) => {
        write();
        exits(66, `${NO_TARGET}\n`)(child, write);
      },
      { checkHealth: async () => false },
    ],
  ])(
    'starts no second daemon when the first one %s',
    async (_case, fate, extra) => {
      const { h, spawned } = starting([fate], 'darwin', extra);

      await expect(h.supervisor.start()).rejects.toThrow(
        /exited during startup/,
      );

      expect(spawned).toHaveLength(1);
    },
  );

  it('ends the start on a plain spawn that fails', async () => {
    const { h, spawned } = starting([spawnFails], 'linux');

    await expect(h.supervisor.start()).rejects.toThrow('spawn ENOENT');

    expect(spawned).toHaveLength(1);
  });

  it('tries the plain start no more than once', async () => {
    const { h, spawned } = starting([exits(66, `${NO_TARGET}\n`), spawnFails]);

    await expect(h.supervisor.start()).rejects.toThrow('spawn ENOENT');

    expect(spawned).toHaveLength(2);
  });

  it('keeps a live daemon that reports an error while starting', async () => {
    const { h, children, spawned, logs } = starting([
      (child, write) => {
        setTimeout(() => {
          child.emit('error', new Error('kill EPERM'));
          write();
        }, 0);
      },
    ]);

    await h.supervisor.start();
    await h.supervisor.stop();

    expect(spawned).toHaveLength(1);
    expect(children[0]?.signals).toContain('SIGTERM');
    expect(logs).toContain(
      'warn the daemon process reported an error: kill EPERM',
    );
  });

  it('does not fall back on a message it could not read to the end', async () => {
    vi.useFakeTimers();
    try {
      const { h, spawned } = starting([
        (child) => {
          setTimeout(() => {
            child.exitCode = 66;
            child.emit('exit', 66, null);
            child.stderr.emit('data', Buffer.from(`${NO_TARGET}\n`));
          }, 0);
        },
      ]);
      const rejected = expect(h.supervisor.start()).rejects.toThrow(
        /exited during startup/,
      );

      await vi.advanceTimersByTimeAsync(2_000);

      await rejected;
      expect(spawned).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['a program that does not exist', ['-a', '/nonexistent/geniro'], NO_TARGET],
    [
      'a flag it does not know',
      ['-Q', '/usr/bin/true'],
      '/usr/sbin/taskpolicy: illegal option -- Q',
    ],
  ])('reads what taskpolicy itself says of %s', async (_case, argv, said) => {
    // Elsewhere a shell stands in, with the same code and the same words.
    const code = argv[0] === '-a' ? 66 : 64;
    const real = (): ChildProcess =>
      process.platform === 'darwin'
        ? nodeSpawn(TASKPOLICY_PATH, argv, { stdio: 'pipe' })
        : nodeSpawn('/bin/sh', ['-c', `echo "${said}" >&2; exit ${code}`], {
            stdio: 'pipe',
          });
    let pidfile: DaemonInfo | null = null;
    const commands: string[] = [];
    const logs: string[] = [];
    const h = harness({
      pidfile: null,
      extra: {
        platform: 'darwin',
        readDaemonInfo: () => pidfile,
        spawn: ((command: string) => {
          commands.push(command);
          if (command === TASKPOLICY_PATH) {
            return real();
          }
          const child = new FakeChild(6_100);
          pidfile = info({ pid: child.pid, version: '0.2.0' });
          return child;
        }) as unknown as DaemonSupervisorOptions['spawn'],
        log: (level, message) => logs.push(`${level} ${message}`),
      },
    });

    await h.supervisor.start();

    expect(commands).toEqual([TASKPOLICY_PATH, process.execPath]);
    expect(logs).toEqual([`${WARNING}${said}`]);
  });
});

describe('quitting when the daemon being started has already ended', () => {
  const ends: [string, NodeJS.Platform, (child: FakeChild) => void][] = [
    [
      'exited',
      'linux',
      (child) => {
        child.exitCode = 1;
        child.emit('exit', 1, null);
      },
    ],
    [
      'was killed',
      'linux',
      (child) => {
        Object.assign(child, { signalCode: 'SIGKILL' });
        child.emit('exit', null, 'SIGKILL');
      },
    ],
    [
      'was refused by taskpolicy',
      'darwin',
      (child) => {
        child.exitCode = 66;
        child.emit('exit', 66, null);
        child.stderr.emit('data', Buffer.from('taskpolicy: posix_spawn: x\n'));
        child.emit('close', 66, null);
      },
    ],
    [
      'could not be spawned',
      'darwin',
      (child) => {
        Object.assign(child, { pid: undefined });
        child.emit('error', new Error('spawn ENOENT'));
      },
    ],
  ];

  it.each(ends)(
    'returns at once, signalling nothing, when the child %s',
    async (_case, platform, end) => {
      vi.useFakeTimers();
      try {
        const h = harness({
          pidfile: null,
          graceMs: 7_000,
          pollMs: 10,
          extra: { platform, readDaemonInfo: () => null },
        });
        const rejected = expect(h.supervisor.start()).rejects.toThrow();
        end(h.child);

        let stopped = false;
        const stopping = h.supervisor.stop().then(() => {
          stopped = true;
        });
        await vi.advanceTimersByTimeAsync(10);

        expect(stopped).toBe(true);
        await vi.advanceTimersByTimeAsync(10_000);
        await stopping;
        await rejected;
        expect(h.child.signals).toEqual([]);
        expect(h.exits).toEqual([]);
        expect(h.spawned).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    },
  );
});

describe('a daemon that wrote node’s own start into its pidfile', () => {
  const older = info({
    pid: 1111,
    version: '0.1.0',
    pidStartedAtMs: RECORDED_START + 3_000,
  });
  const vouching: Partial<DaemonSupervisorOptions> = {
    readLockStartTime: (pid) => (pid === 1111 ? RECORDED_START : null),
  };
  const silent = (current: DaemonInfo | null): boolean => current?.pid !== 1111;

  it('is replaced when its lock holds the kernel’s start', async () => {
    const h = harness({ pidfile: older, extra: vouching });

    await h.supervisor.start();

    expect(h.kills[0]).toEqual({ pid: 1111, signal: 'SIGTERM' });
    expect(h.spawned).toHaveLength(1);
  });

  it('is left alone when nothing vouches for the pid', async () => {
    const h = harness({
      pidfile: older,
      extra: { readLockStartTime: () => null },
    });

    await h.supervisor.start();

    expect(h.kills).toEqual([]);
    expect(h.spawned).toEqual([]);
  });

  it('is not taken for a recycled pid while it does not answer', async () => {
    const h = harness({ pidfile: older, healthy: silent, extra: vouching });

    await expect(h.supervisor.start()).rejects.toThrow(
      /refusing to signal or start a second daemon/,
    );

    expect(h.removed).toEqual([]);
    expect(h.spawned).toEqual([]);
    expect(h.kills).toEqual([]);
  });

  it('is swept, unsignalled, when its pid is another process now', async () => {
    const h = harness({
      pidfile: older,
      healthy: silent,
      startTime: () => RECORDED_START + 60_000,
      extra: vouching,
    });

    await h.supervisor.start();

    expect(h.kills).toEqual([]);
    expect(h.spawned).toHaveLength(1);
  });
});

describe('defaultReadStartTime', () => {
  it('reads a start time under a locale whose dates cannot be parsed', () => {
    vi.stubEnv('LC_ALL', 'ru_RU.UTF-8');
    try {
      expect(defaultReadStartTime(process.pid)).toEqual(expect.any(Number));
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('daemonBaseEnv', () => {
  it('drops the stand switch in a packaged app and passes it on in a dev one', () => {
    const env = { GENIRO_STAND: '1', PATH: '/usr/bin' };

    expect(daemonBaseEnv(env, true)).toEqual({ PATH: '/usr/bin' });
    expect(daemonBaseEnv(env, false)).toEqual(env);
  });
});
