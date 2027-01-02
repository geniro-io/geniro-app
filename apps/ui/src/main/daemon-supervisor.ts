import {
  type ChildProcess,
  execFileSync,
  spawn as nodeSpawn,
} from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { app } from 'electron';

import {
  DAEMON_INSPECT_PORT,
  type DaemonHandle,
  resolveDaemonInspect,
  type Settings,
} from '../shared/contracts';
import { MemoryFailureListener } from './daemon-memory-failure';
import {
  bootStepOf,
  consumeCrashMark,
  DAEMON_COMPACTION_MARK_NAME,
  DAEMON_CRASH_MARK_NAME,
  DAEMON_EXIT_NOTE_NAME,
  DAEMON_LOCK_NAME,
  DAEMON_MIGRATION_ERROR_NAME,
  DAEMON_MIGRATION_EXIT_CODE,
  DAEMON_STOP_CAUSE_NAME,
  type DaemonExitNote,
  type DaemonInfo,
  type DaemonMigrationError,
  type DaemonMigrationProgress,
  type DaemonStopCause,
  isPlausiblePid,
  parseMigratingLine,
  PIDFILE_NAME,
  readDaemonInfo,
  readLockStartTime,
  readMigrationError,
  stampEntry,
  writeExitNote,
  writeStopCause,
} from './daemon-pidfile';
import { neutralEnv } from './probe-env';
import { adoptLoginShellPath } from './process-path';
import { withWellKnownDirs } from './resolve-binary';
import { readSettings } from './settings';

/**
 * How long a daemon we spawned may take to come up before it is killed.
 *
 * A boot reads history (the schema sync, the reconciles before listen), so its
 * cost grows with the profile and with a cold disk cache. The old 15 s was
 * measured too short: a 5.9 GB profile booted in 19 s on a cold cache, was
 * killed at 15 s, and the Retry booted it again from scratch — the ~35 s
 * "loading" a user sees. A slow boot that is still alive is worth waiting for;
 * one that died says so at once through `exitCode`, so a long deadline costs
 * nothing on the failure path.
 */
const START_TIMEOUT_MS = 90_000;

/**
 * The deadline for a start that compacts the database first: a VACUUM runs for
 * as long as the live data takes to copy, before the daemon listens.
 */
const COMPACTING_START_TIMEOUT_MS = 30 * 60_000;
const HEALTH_POLL_INTERVAL_MS = 200;
/** `-a` runs a program with an application's scheduling priority (macOS). */
export const TASKPOLICY_PATH = '/usr/sbin/taskpolicy';
/** Its exit codes for a flag it does not know and a program it cannot run. */
const TASKPOLICY_REFUSAL_CODES = [64, 66];
/** A line `taskpolicy` writes itself: it has not become the daemon. */
const TASKPOLICY_REFUSAL = /^(\/usr\/sbin\/)?taskpolicy: .*/m;
/** Per-attempt cap on the /health fetch — a wedged-but-listening daemon must
 * not stall start() on undici's multi-minute default. */
const HEALTH_FETCH_TIMEOUT_MS = 2_000;
const KILL_CONFIRM_MS = 1_000;
/** How long the next daemon waits for the last words of one that aborted, whose
 * stderr something else may hold open. */
const LAST_WORDS_WAIT_MS = 2_000;
/**
 * Shutdown-timing invariant across the process boundary: UI grace > daemon
 * registry drain (SHUTDOWN_DRAIN_MS = 5s, apps/daemon …/services/process-registry.ts)
 * ≥ PTY group-SIGKILL escalation (KILL_ESCALATION_MS = 3s, …/services/pty.service.ts).
 * A grace below the drain SIGKILLs the daemon mid-drain, skipping pidfile
 * cleanup and orphaning SIGHUP-ignoring PTY groups.
 */
const SHUTDOWN_GRACE_MS = 7_000;
/**
 * How long a daemon WE spawned may sit with no client and no in-flight turn
 * before exiting itself (`GENIRO_IDLE_EXIT_MS`).
 *
 * It exists for the launches this supervisor can never clean up after: a
 * force-quit or a crash of the shell leaves the daemon running, `stop()` only
 * terminates the child it still owns, and a later launch adopts it rather than
 * replacing it. Ten minutes is chosen against BOTH failure modes — long enough
 * that quitting and reopening still adopts a warm daemon (and that a macOS
 * window closed with the app left in the Dock does not lose its backend under
 * the user), short enough that an abandoned one is measured in minutes rather
 * than the days that were actually observed.
 *
 * Only ever passed to a daemon we spawn: `pnpm daemon:dev` and the throwaway
 * daemon `pnpm generate:api` boots have no client by design.
 */
const DAEMON_IDLE_EXIT_MS = 600_000;

/**
 * How long `stop()` waits for a start or restart already in flight before it
 * stops what it can see anyway.
 *
 * `before-quit` awaits `stop()`, so an unbounded wait here is a ⌘Q that never
 * quits. Every step of a start is bounded on its own (the health fetches, the
 * termination grace, the login-shell probe), and each of them checks
 * `stopping` — so in practice the start settles well inside this. It exists
 * for the step nobody has bounded yet.
 */
const STOP_WAITS_FOR_START_MS = 10_000;

/**
 * The waits between respawns of a daemon this app OWNS that died on its own —
 * one entry per attempt, and the table's end is the end of trying.
 *
 * Capped rather than endless because a daemon that dies on every launch (a
 * database it cannot open, a port it cannot bind) would otherwise be spawned
 * every half minute for as long as the app is open; after the last attempt the
 * connection banner's Retry is the way back, and pressing it starts a fresh
 * budget.
 */
const RESPAWN_DELAYS_MS: readonly number[] = [
  1_000, 2_000, 5_000, 15_000, 30_000,
];

/**
 * How long a daemon has to have been serving for its death to count as a NEW
 * failure rather than the next one in a crash loop — the point at which the
 * respawn budget starts over.
 */
const RESPAWN_STABLE_MS = 60_000;

function pidfilePath(): string {
  return join(app.getPath('userData'), PIDFILE_NAME);
}

/**
 * Locate the built daemon entry. A packaged app ships the daemon as a
 * self-contained tree under Resources/daemon (see scripts/build-mac.mjs);
 * dev launches resolve the workspace dist relative to the bundled main
 * process.
 *
 * `dist/main.js` is produced by `pnpm build` alone, never by `electron-vite
 * dev` — so until turbo's `dev` task gained `dependsOn: ["^build"]`, launching
 * the app ran whatever compile happened to be lying here. Measured: source on
 * the latest `main`, `dist/main.js` from four days earlier, and a daemon
 * relaunched that morning still serving it. The `@geniro/daemon` dependency in
 * this app's package.json exists ONLY to give turbo that ordering edge — the
 * renderer imports nothing from it.
 */
function resolveDaemonEntry(): string {
  const candidates = [
    join(process.resourcesPath ?? '', 'daemon', 'dist', 'main.js'),
    join(
      __dirname,
      '..',
      '..',
      '..',
      '..',
      'apps',
      'daemon',
      'dist',
      'main.js',
    ),
    join(app.getAppPath(), '..', '..', 'apps', 'daemon', 'dist', 'main.js'),
    join(process.cwd(), 'apps', 'daemon', 'dist', 'main.js'),
  ];
  const found = candidates.find((c) => existsSync(c));
  if (!found) {
    throw new Error(
      'daemon entry not found — build @geniro/daemon (pnpm build) first',
    );
  }
  return found;
}

/**
 * Version of the daemon we would spawn (its package.json sits one level above
 * dist/main.js in both the packaged Resources/daemon tree and the workspace).
 * Null when unreadable — the caller then skips the version gate rather than
 * killing a healthy daemon on a bad read.
 */
function bundledDaemonVersion(entry: string): string | null {
  try {
    const pkg = JSON.parse(
      readFileSync(join(dirname(entry), '..', 'package.json'), 'utf8'),
    ) as { version?: unknown };
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

function defaultIsAlive(pid: number): boolean {
  // Mirror pidfile.ts: a non-positive/non-integer pid is never a real process
  // (process.kill(0,…) signals our own group, kill(-1,…) broadcasts).
  if (!isPlausiblePid(pid)) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export async function defaultCheckHealth(
  host: string,
  port: number,
): Promise<boolean> {
  try {
    // /health/check is the @packages/http-server readiness endpoint (cloned
    // from Geniro), unauthenticated and version-neutral.
    const res = await fetch(`http://${host}:${port}/health/check`, {
      signal: AbortSignal.timeout(HEALTH_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      return false;
    }
    const body: unknown = await res.json();
    // status is @packages/http-server's HealthStatus.Ok — the literal 'Ok'.
    return (
      typeof body === 'object' &&
      body !== null &&
      (body as { status?: unknown }).status === 'Ok' &&
      typeof (body as { version?: unknown }).version === 'string'
    );
  } catch {
    return false;
  }
}

export async function defaultCheckIdentity(
  handle: DaemonHandle,
): Promise<boolean> {
  try {
    const res = await fetch(`http://${handle.host}:${handle.port}/v1/chats`, {
      headers: { authorization: `Bearer ${handle.token}` },
      signal: AbortSignal.timeout(HEALTH_FETCH_TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * How far a probed start time may sit from the recorded one and still count as
 * the same process. Mirrors the daemon's `PROCESS_IDENTITY_TOLERANCE_MS`:
 * `ps -o lstart` has one-second resolution, so this is rounding slack, not a
 * guess, and it is the only thing between a recycled pid and a SIGTERM aimed at
 * whatever now holds it.
 */
const PROCESS_IDENTITY_TOLERANCE_MS = 2_000;

const TEAM_RUNS_PATH = '/v1/teams/runs';

/** Where a daemon built before the Workflow → Team rename lists its team runs. */
const LEGACY_TEAM_RUNS_PATH = '/v1/workflows/runs';

/** A `pending` run is a chat nobody has sent anything in yet: it holds no agent. */
function hasLiveRun(body: unknown): boolean {
  return (
    Array.isArray(body) &&
    body.some(
      (run) =>
        typeof run === 'object' &&
        run !== null &&
        (run as { status?: unknown }).status === 'running',
    )
  );
}

/**
 * Whether the daemon has a chat turn or a team run in flight.
 *
 * Both surfaces, because either one can hold live agent children and a
 * replacement kills them all. A non-ok response throws so the caller's
 * fail-toward-busy guard sees it, rather than reading an error body as "idle".
 * The daemon being replaced is often an older build, which serves team runs
 * under {@link LEGACY_TEAM_RUNS_PATH}; reading that one only as busy would
 * leave it running for good.
 */
export async function defaultCheckBusy(handle: DaemonHandle): Promise<boolean> {
  const get = (path: string): Promise<Response> =>
    fetch(`http://${handle.host}:${handle.port}${path}`, {
      headers: { authorization: `Bearer ${handle.token}` },
      signal: AbortSignal.timeout(HEALTH_FETCH_TIMEOUT_MS),
    });
  const body = async (path: string, res: Response): Promise<unknown> => {
    if (!res.ok) {
      throw new Error(`${path} answered ${res.status}`);
    }
    return res.json();
  };
  const teamRuns = async (): Promise<unknown> => {
    const res = await get(TEAM_RUNS_PATH);
    return res.status === 404
      ? body(LEGACY_TEAM_RUNS_PATH, await get(LEGACY_TEAM_RUNS_PATH))
      : body(TEAM_RUNS_PATH, res);
  };
  const [chats, runs] = await Promise.all([
    get('/v1/chats').then((res) => body('/v1/chats', res)),
    teamRuns(),
  ]);
  return hasLiveRun(chats) || hasLiveRun(runs);
}

/** The kernel's start time for `pid` in epoch ms, or null if unreadable. */
export function defaultReadStartTime(pid: number): number | null {
  if (!isPlausiblePid(pid)) {
    return null;
  }
  try {
    const out = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      // `Date.parse` cannot read the weekday and month of another locale.
      env: { ...neutralEnv(), LC_ALL: 'C' },
    });
    const parsed = Date.parse(out.trim());
    return Number.isNaN(parsed) ? null : parsed;
  } catch {
    // Non-zero exit means the pid is gone, or `ps` refused. Either way this is
    // "cannot confirm", which the caller must not read as confirmation.
    return null;
  }
}

/** Nothing left to signal: it exited, or was never spawned. */
function hasEnded(child: ChildProcess): boolean {
  return (
    child.pid === undefined ||
    child.exitCode !== null ||
    (child.signalCode ?? null) !== null
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Whether a daemon's exit was a stop somebody ASKED for rather than a death.
 *
 * A clean exit, or the two signals that mean "please stop". The daemon's own
 * idle exit is the common case and it arrives as SIGTERM, not code 0: it
 * signals itself so Nest's shutdown hooks run, and Nest re-raises the signal
 * once they have. Everything else — a non-zero code (the crash guards exit 1),
 * SIGKILL (the OOM killer, a `kill -9`), SIGSEGV, SIGABRT — is a daemon that
 * died with work to do.
 */
export function exitedOnRequest(
  code: number | null,
  signal: NodeJS.Signals | null,
): boolean {
  return code === 0 || signal === 'SIGTERM' || signal === 'SIGINT';
}

function toHandle(info: DaemonInfo): DaemonHandle {
  return {
    host: info.host,
    port: info.port,
    token: info.token,
    version: info.version,
    startedAt: info.startedAt,
  };
}

/** Test seams, not user config — every slot defaults to the real implementation. */
export interface DaemonSupervisorOptions {
  spawn?: typeof nodeSpawn;
  readDaemonInfo?: (path: string) => DaemonInfo | null;
  isAlive?: (pid: number) => boolean;
  checkHealth?: (host: string, port: number) => Promise<boolean>;
  checkIdentity?: (handle: DaemonHandle) => Promise<boolean>;
  checkBusy?: (handle: DaemonHandle) => Promise<boolean>;
  readStartTime?: (pid: number) => number | null;
  /** The start `daemon.lock` records for `pid`, or null. */
  readLockStartTime?: (pid: number) => number | null;
  killPid?: (pid: number, signal: NodeJS.Signals) => void;
  platform?: NodeJS.Platform;
  resolveEntry?: () => string;
  bundledVersion?: (entry: string) => string | null;
  removePidfile?: (path: string) => void;
  /** Whether the daemon at `pid` exited by a crash (`DAEMON_CRASH_MARK_NAME`). */
  consumeCrashMark?: (pid: number) => boolean;
  /** Leave the next daemon the note of why this one stopped (`DAEMON_STOP_CAUSE_NAME`). */
  writeStopCause?: (cause: DaemonStopCause) => void;
  /** Leave the record of how an owned daemon exited (`DAEMON_EXIT_NOTE_NAME`). */
  writeExitNote?: (exit: DaemonExitNote) => void;
  /** Whether the next start compacts the database first (`DAEMON_COMPACTION_MARK_NAME`). */
  compactionPending?: () => boolean;
  /** The daemon's report of the migration that failed (`DAEMON_MIGRATION_ERROR_NAME`). */
  readMigrationError?: () => DaemonMigrationError | null;
  /**
   * Told each migration step a starting daemon reports, and null once that
   * start has settled either way — what the startup screen's "Updating your
   * data…" follows.
   */
  onMigrating?: (progress: DaemonMigrationProgress | null) => void;
  pollIntervalMs?: number;
  startTimeoutMs?: number;
  shutdownGraceMs?: number;
  stopWaitMs?: number;
  respawnDelaysMs?: readonly number[];
  respawnStableMs?: number;
  /** How long the daemon waits with no client before it exits; null on a server, where it never does. */
  idleExitMs?: number | null;
  /**
   * Told about every daemon a START brought up — spawned or adopted, and every
   * respawn after one this app owned died — so the windows can be handed its
   * address. Not told about `restart()`'s, which its caller announces itself,
   * nor about a start that found the daemon it already held still answering:
   * nothing changed, and the renderer re-attaching would drop a live socket.
   */
  onStarted?: (handle: DaemonHandle) => void;
  /** Where the supervisor says what it did about a daemon that died. */
  log?: (level: 'info' | 'warn' | 'error', message: string) => void;
}

/** TWIN: `SYSTEM_LOCALE_ENV` in `apps/daemon/src/v1/agents/utils/child-locale.ts`. */
export const SYSTEM_LOCALE_ENV = 'GENIRO_SYSTEM_LOCALE';

/**
 * The Settings cliPaths overrides as the daemon reads them — ONE JSON map in
 * `GENIRO_CLI_PATHS`, keyed by agent kind, blank entries dropped; absent when
 * nothing is overridden. One variable for every CLI, so a CLI added later needs
 * no new name on either side.
 *
 * TWIN PARSER: `apps/daemon/src/v1/agents/utils/agent-binary.ts`
 * (`resolveAgentBinary`) — the map's shape is the whole contract.
 */
export function cliPathsEnv(
  cliPaths: Settings['cliPaths'],
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const [kind, path] of Object.entries(cliPaths)) {
    const trimmed = path?.trim();
    if (trimmed) {
      map[kind] = trimmed;
    }
  }
  return Object.keys(map).length === 0
    ? {}
    : { GENIRO_CLI_PATHS: JSON.stringify(map) };
}

/** TWIN: `standMode` in `apps/daemon/src/environments/environment.prod.ts`. */
export const STAND_ENV = 'GENIRO_STAND';

/**
 * The environment a daemon is spawned with, before the supervisor's own
 * keys. A packaged app drops the stand switch: a real profile on a daemon that
 * read it would take an id of its own, leaving every thread read-only.
 */
export function daemonBaseEnv(
  env: NodeJS.ProcessEnv,
  isPackaged: boolean,
): NodeJS.ProcessEnv {
  if (!isPackaged) {
    return env;
  }
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => key !== STAND_ENV),
  );
}

function migrationFailureText(report: DaemonMigrationError | null): string {
  if (report === null) {
    return `updating your data failed — the daemon left no report (exit code ${DAEMON_MIGRATION_EXIT_CODE})`;
  }
  const at = `updating your data failed at ${report.id} (step ${report.step} of ${report.of})`;
  const copies = report.backupDir
    ? ` — copies of the files it touched are in ${report.backupDir}`
    : '';
  if (report.kind === 'database') {
    return `${at} and nothing was changed: ${report.message}`;
  }
  if (report.kind === 'files') {
    return `${at}; the steps before it were kept: ${report.message}${copies}`;
  }
  return `${at}: ${report.message}${copies}`;
}

/** `taskpolicy` never ran the daemon, so a plain start cannot make a second one. */
class TaskpolicyRefusedError extends Error {}

/**
 * A start the daemon refused because a migration of the user's data failed — a
 * database step rolled back, or a file step stopped after the database
 * committed. Starting it again would fail the same step, so nothing
 * respawns after it; the startup screen's Retry is still the user's to press.
 */
export class DaemonMigrationFailedError extends Error {
  constructor(readonly report: DaemonMigrationError | null) {
    super(migrationFailureText(report));
    this.name = 'DaemonMigrationFailedError';
  }
}

/**
 * Spawns and supervises the loopback daemon child. Reuses a healthy daemon left
 * running by a prior UI instance (via the pidfile) ONLY when its version matches
 * the bundled daemon — after an auto-update, a leftover old daemon is torn down
 * and respawned so the shell and daemon can never skew. Sweeps orphaned
 * pidfiles, and tears down only the process it owns on quit.
 */
export class DaemonSupervisor {
  private child: ChildProcess | null = null;
  private owned = false;
  private handle: DaemonHandle | null = null;
  private currentPid: number | null = null;
  private startPromise: Promise<DaemonHandle> | null = null;
  private restartPromise: Promise<DaemonHandle> | null = null;
  private restartGeneration = 0;
  private stopping = false;
  /**
   * Children a RESTART signalled — their exit is the one this process asked
   * for, not a death to respawn after, and it lands while the child is still
   * the current one. (A `stop()` needs no entry: `stopping` already says it,
   * and a boot that never came up is not serving, so neither respawns.)
   */
  private readonly endedOnPurpose = new WeakSet<ChildProcess>();
  /** When the daemon behind {@link handle} began serving. */
  private servingSince = 0;
  private respawnAttempts = 0;
  private respawnTimer: ReturnType<typeof setTimeout> | null = null;
  private taskpolicyRefused = false;
  /** Pending while an aborted daemon's last words are still being read. */
  private lastWords: Promise<void> | null = null;

  private readonly platform: NodeJS.Platform;
  private readonly spawn: typeof nodeSpawn;
  private readonly readInfo: (path: string) => DaemonInfo | null;
  private readonly isAlive: (pid: number) => boolean;
  private readonly checkHealth: (
    host: string,
    port: number,
  ) => Promise<boolean>;
  private readonly checkIdentity: (handle: DaemonHandle) => Promise<boolean>;
  private readonly checkBusy: (handle: DaemonHandle) => Promise<boolean>;
  private readonly readStartTime: (pid: number) => number | null;
  private readonly readLockStartTime: (pid: number) => number | null;
  private readonly killPid: (pid: number, signal: NodeJS.Signals) => void;
  private readonly resolveEntry: () => string;
  private readonly bundledVersion: (entry: string) => string | null;
  private readonly removePidfile: (path: string) => void;
  private readonly consumeCrashMark: (pid: number) => boolean;
  private readonly writeStopCause: (cause: DaemonStopCause) => void;
  private readonly writeExitNote: (exit: DaemonExitNote) => void;
  private readonly compactionPending: () => boolean;
  private readonly readMigrationError: () => DaemonMigrationError | null;
  private readonly onMigrating: (
    progress: DaemonMigrationProgress | null,
  ) => void;
  private migration: DaemonMigrationProgress | null = null;
  private readonly pollIntervalMs: number;
  private readonly startTimeoutMs: number;
  private readonly shutdownGraceMs: number;
  private readonly stopWaitMs: number;
  private readonly respawnDelaysMs: readonly number[];
  private readonly respawnStableMs: number;
  private readonly idleExitMs: number | null;
  private readonly onStarted: (handle: DaemonHandle) => void;
  private readonly log: (
    level: 'info' | 'warn' | 'error',
    message: string,
  ) => void;

  constructor(options: DaemonSupervisorOptions = {}) {
    this.spawn = options.spawn ?? nodeSpawn;
    this.platform = options.platform ?? process.platform;
    this.readInfo = options.readDaemonInfo ?? readDaemonInfo;
    this.isAlive = options.isAlive ?? defaultIsAlive;
    this.checkHealth = options.checkHealth ?? defaultCheckHealth;
    this.checkIdentity = options.checkIdentity ?? defaultCheckIdentity;
    this.checkBusy = options.checkBusy ?? defaultCheckBusy;
    this.readStartTime = options.readStartTime ?? defaultReadStartTime;
    this.readLockStartTime =
      options.readLockStartTime ??
      ((pid) =>
        readLockStartTime(
          join(app.getPath('userData'), DAEMON_LOCK_NAME),
          pid,
        ));
    this.killPid =
      options.killPid ?? ((pid, signal) => process.kill(pid, signal));
    this.resolveEntry = options.resolveEntry ?? resolveDaemonEntry;
    this.bundledVersion = options.bundledVersion ?? bundledDaemonVersion;
    this.removePidfile =
      options.removePidfile ?? ((path) => rmSync(path, { force: true }));
    this.consumeCrashMark =
      options.consumeCrashMark ??
      ((pid) =>
        consumeCrashMark(
          join(app.getPath('userData'), DAEMON_CRASH_MARK_NAME),
          pid,
        ));
    this.writeStopCause =
      options.writeStopCause ??
      ((cause) =>
        writeStopCause(
          join(app.getPath('userData'), DAEMON_STOP_CAUSE_NAME),
          cause,
        ));
    this.writeExitNote =
      options.writeExitNote ??
      ((exit) =>
        writeExitNote(
          join(app.getPath('userData'), DAEMON_EXIT_NOTE_NAME),
          exit,
        ));
    this.compactionPending =
      options.compactionPending ??
      (() =>
        existsSync(join(app.getPath('userData'), DAEMON_COMPACTION_MARK_NAME)));
    this.readMigrationError =
      options.readMigrationError ??
      (() =>
        readMigrationError(
          join(app.getPath('userData'), DAEMON_MIGRATION_ERROR_NAME),
        ));
    this.onMigrating = options.onMigrating ?? (() => undefined);
    this.pollIntervalMs = options.pollIntervalMs ?? HEALTH_POLL_INTERVAL_MS;
    this.startTimeoutMs = options.startTimeoutMs ?? START_TIMEOUT_MS;
    this.shutdownGraceMs = options.shutdownGraceMs ?? SHUTDOWN_GRACE_MS;
    this.stopWaitMs = options.stopWaitMs ?? STOP_WAITS_FOR_START_MS;
    this.respawnDelaysMs = options.respawnDelaysMs ?? RESPAWN_DELAYS_MS;
    this.respawnStableMs = options.respawnStableMs ?? RESPAWN_STABLE_MS;
    this.idleExitMs =
      options.idleExitMs === undefined
        ? DAEMON_IDLE_EXIT_MS
        : options.idleExitMs;
    this.onStarted = options.onStarted ?? (() => undefined);
    this.log =
      options.log ??
      ((level, message) => {
        console[level === 'info' ? 'log' : level](`[ui] ${message}`);
      });
  }

  /**
   * Whether a running daemon may be adopted, or is a stale build to replace.
   *
   * Named for what it DECIDES, not for what it proves: several inputs are
   * unidentifiable rather than current, and every one of them is adopted
   * anyway. Restarting a healthy daemon costs the user their in-flight turn,
   * so "cannot tell" resolves toward leaving it alone — deliberately, and only
   * where the alternative would be a kill on no evidence.
   *
   * `version` cannot make this call: it is the package version, unchanged
   * between rebuilds, so a rebuilt daemon was adopted over and the app went on
   * serving the previous compile. Measured here as a `pnpm dev` daemon four
   * days old, missing a module that had landed since, so a rebuild appeared to
   * change nothing and the instrumentation written to diagnose a bug never ran.
   * The stamp is mtime+size of the entry script: probe-verified that a turbo
   * CACHE HIT leaves both untouched (so an unchanged tree does not churn the
   * daemon), while any real build `rm -rf`s `dist/` and recompiles, moving
   * mtime even for a change that never reaches `main.js` itself.
   *
   * The adopt-anyway cases, each for its own reason:
   * - a DIFFERENT path — `pnpm daemon:dev` on TypeScript source, or a packaged
   *   daemon beside a dev one. A different thing, not an older one, and
   *   killing it would take down a developer's watch loop.
   * - an entry THIS process cannot stat — nothing to compare against.
   * - a recorded stamp that is unreadable on both sides, which would otherwise
   *   terminate and respawn a daemon that records the same unreadable stamp
   *   again, every launch, forever.
   */
  private mayAdopt(existing: DaemonInfo, entry: string): boolean {
    const mine = stampEntry(entry, statSync);
    if (existing.entry.path !== mine.path) {
      return true;
    }
    if (mine.mtimeMs === null || existing.entry.mtimeMs === null) {
      return true;
    }
    return (
      existing.entry.mtimeMs === mine.mtimeMs &&
      existing.entry.size === mine.size
    );
  }

  /**
   * Whether a daemon this process does not own is in the middle of something.
   *
   * Replacing one tears down every agent child it registered, so an in-flight
   * turn dies without notice — in ANOTHER window, which is what makes it
   * unattributable to the user. That was tolerable while replacement happened
   * once per release; a rebuild now triggers it, and two windows plus a
   * `pnpm dev` is an ordinary afternoon.
   *
   * Errs toward BUSY. A daemon we cannot interrogate is one we must not kill:
   * adopting a stale daemon is recoverable by quitting and relaunching, while
   * a turn killed mid-flight is not recoverable at all.
   */
  /**
   * Whether the daemon this supervisor serves runs anything a restart would
   * kill — asked again right before a restart the user pressed for, since the
   * page's own check was made earlier. Errs toward busy, as {@link isBusy}.
   */
  async isServingWork(): Promise<boolean> {
    return this.handle === null ? false : this.isBusy(this.handle);
  }

  private async isBusy(handle: DaemonHandle): Promise<boolean> {
    try {
      return (await this.checkBusy(handle)) !== false;
    } catch {
      return true;
    }
  }

  /**
   * Whether `pid` is still the process the pidfile describes.
   *
   * The daemon records its own start time, and this compares the kernel's. A
   * bare `kill(pid, 0)` cannot tell a recycled pid from the original — macOS
   * wraps them — and the next statement SIGTERMs it, so an unconfirmed identity
   * here means signalling a stranger: the user's own editor, their own
   * interactive `claude`.
   *
   * TWIN of the daemon's `utils/process-identity.ts`, which solves exactly this
   * for the child journal and the instance lock. The two apps share no code, so
   * the tolerance and the `ps` field must move together.
   *
   * Unconfirmable reads as NOT the same process, so the caller declines to
   * signal — the same direction that module takes, and for the same reason.
   */
  private confirmIdentity(existing: DaemonInfo): boolean {
    const actual = this.readStartTime(existing.pid);
    return actual !== null && this.startedAsRecorded(existing, actual);
  }

  /**
   * Whether the live process at the recorded pid is POSITIVELY someone else —
   * the kernel's start time was read and it is not the one the daemon wrote.
   *
   * Stricter than `!confirmIdentity`, deliberately: an unreadable start time
   * is "cannot tell", and that still fails closed below. Only a proven mismatch is licence to treat the pidfile as a
   * leftover — a daemon that died without cleaning up (a SIGKILL, a crash)
   * whose pid macOS has since handed to something else. Before this, that
   * stranger failing the health check blocked every launch, forever.
   */
  private isRecycledPid(existing: DaemonInfo): boolean {
    const actual = this.readStartTime(existing.pid);
    return actual !== null && !this.startedAsRecorded(existing, actual);
  }

  // An older daemon put node's own start in its pidfile, seconds late on a
  // starved Mac; its `daemon.lock` holds the kernel's.
  private startedAsRecorded(existing: DaemonInfo, actual: number): boolean {
    return [existing.pidStartedAtMs, this.readLockStartTime(existing.pid)].some(
      (recorded) =>
        recorded !== null &&
        Math.abs(actual - recorded) <= PROCESS_IDENTITY_TOLERANCE_MS,
    );
  }

  /**
   * Make sure a daemon is running and answering, and return its handle.
   *
   * The entry point for every "bring it up" — launch, the Dock re-activating
   * the app, the connection banner's Retry — so it is safe to call when one is
   * already up: a held daemon that still answers is returned as it is, never
   * re-adopted (which would mark this app's OWN child as someone else's, so
   * `stop()` would leave it running past quit). A caller asking for a daemon is
   * also a fresh respawn budget.
   */
  start(): Promise<DaemonHandle> {
    this.cancelRespawn();
    this.respawnAttempts = 0;
    return this.beginStart();
  }

  private beginStart(): Promise<DaemonHandle> {
    if (this.stopping) {
      return Promise.reject(new Error('daemon supervisor is stopping'));
    }
    // A restart in flight is JOINED rather than raced. Starting beside it
    // either adopts the daemon the restart just spawned — reading its pidfile,
    // as `owned = false`, so `stop()` skipped it and it outlived quit — or, in
    // the gap after the restart removed the old pidfile, spawns a second one.
    // A restart that fails leaves nothing running, so an ordinary start
    // follows it. Not recorded as `startPromise`: the restart loop awaits that
    // one, and waiting on each other is a deadlock.
    if (this.restartPromise) {
      return this.restartPromise.catch(() => this.beginStart());
    }
    if (this.startPromise) {
      return this.startPromise;
    }
    const pending = this.startNow();
    this.startPromise = pending;
    const clear = (): void => {
      if (this.startPromise === pending) {
        this.startPromise = null;
      }
    };
    void pending.then(clear, clear);
    return pending;
  }

  private async startNow(): Promise<DaemonHandle> {
    const held = this.handle;
    if (held !== null) {
      if (await this.checkHealth(held.host, held.port)) {
        return held;
      }
      const child = this.child;
      if (
        this.owned &&
        child !== null &&
        child.exitCode === null &&
        !(await this.exitsWithin(child, this.shutdownGraceMs))
      ) {
        // Ours, alive, and not answering — busy, or wedged; from here the two
        // look the same. Failing closed is the answer the adopt path below
        // gives a stranger in this state, and for the same reason: a daemon
        // that cannot be interrogated is one whose turns nobody may end.
        throw new Error(
          `daemon pid ${child.pid ?? '?'} is running but not answering its health check`,
        );
      }
      // An ADOPTED daemon dies without telling anyone — no exit event reaches a
      // process that did not spawn it. Forget it and look again below.
      this.forget();
    }
    const entry = this.resolveEntry();
    const existing = this.readInfo(pidfilePath());
    if (existing && this.isAlive(existing.pid)) {
      const existingHandle = toHandle(existing);
      if (
        (await this.checkHealth(existing.host, existing.port)) &&
        (await this.checkIdentity(existingHandle))
      ) {
        const bundled = this.bundledVersion(entry);
        const versionMatches = bundled === null || existing.version === bundled;
        // Two gates stand between "this daemon is not the build I want" and
        // signalling it, and BOTH exist because replacement stopped being rare:
        // it used to fire only on a version bump, i.e. once per release, and now
        // fires on any rebuild. Each answers a question the staleness check
        // cannot: is anyone still using it, and is this pid even still it.
        const replaceable =
          !versionMatches || !this.mayAdopt(existing, entry)
            ? !(await this.isBusy(existingHandle)) &&
              this.confirmIdentity(existing)
            : false;
        if (!replaceable) {
          // Reuse a daemon another UI instance already started.
          this.owned = false;
          this.currentPid = existing.pid;
          this.handle = existingHandle;
          this.servingSince = Date.now();
          this.onStarted(existingHandle);
          return existingHandle;
        }
        this.noteStopCause('restart');
        await this.terminate(existing.pid);
      } else if (!this.isRecycledPid(existing)) {
        throw new Error(
          `daemon pid ${existing.pid} is alive but failed identity/health verification; refusing to signal or start a second daemon`,
        );
      }
      // A recycled pid falls through: the pidfile is a dead daemon's, and the
      // stranger now holding its number is never signalled — only its record
      // is swept.
    }
    this.removePidfileBestEffort();
    if (this.stopping) {
      throw new Error('daemon supervisor stopped during startup');
    }
    const handle = await this.spawnDaemon(entry);
    this.onStarted(handle);
    return handle;
  }

  /** Drop everything known about the current daemon. */
  private forget(): void {
    this.handle = null;
    this.child = null;
    this.currentPid = null;
    this.owned = false;
  }

  private cancelRespawn(): void {
    if (this.respawnTimer !== null) {
      clearTimeout(this.respawnTimer);
      this.respawnTimer = null;
    }
  }

  /**
   * Bring back a daemon this app owned that died on its own, after the next
   * wait in {@link RESPAWN_DELAYS_MS} — and give up at the end of the table.
   *
   * Before this, nothing did: the exit only cleared state, launch and the Dock
   * were the only callers of `start()`, and the banner's Retry merely re-read a
   * handle that no longer existed — so a crashed daemon stayed dead until the
   * app was quit. A respawn that fails schedules the next, so a daemon that
   * cannot come up costs one attempt per step of the table and no more.
   */
  private scheduleRespawn(): void {
    if (this.stopping || this.respawnTimer !== null) {
      return;
    }
    const wait = this.respawnDelaysMs[this.respawnAttempts];
    if (wait === undefined) {
      this.log(
        'error',
        `the daemon keeps dying — gave up after ${this.respawnAttempts} respawn attempt(s); Retry on the connection banner starts it again`,
      );
      return;
    }
    this.respawnAttempts += 1;
    this.log(
      'warn',
      `respawning the daemon in ${wait}ms (attempt ${this.respawnAttempts} of ${this.respawnDelaysMs.length})`,
    );
    this.respawnTimer = setTimeout(() => {
      this.respawnTimer = null;
      if (this.stopping) {
        return;
      }
      this.beginStart().catch((err: unknown) => {
        this.log(
          'error',
          `respawning the daemon failed: ${err instanceof Error ? err.message : String(err)}`,
        );
        if (err instanceof DaemonMigrationFailedError) {
          return;
        }
        this.scheduleRespawn();
      });
    }, wait);
  }

  restart(): Promise<DaemonHandle> {
    if (this.stopping) {
      return Promise.reject(new Error('daemon supervisor is stopping'));
    }
    // The restart brings up its own daemon; a respawn timer firing into the
    // middle of it would only join it, and a fresh budget goes with a fresh
    // daemon.
    this.cancelRespawn();
    this.respawnAttempts = 0;
    this.restartGeneration += 1;
    if (this.restartPromise) {
      return this.restartPromise;
    }
    const pending = this.restartUntilCurrent();
    this.restartPromise = pending;
    const clear = (): void => {
      if (this.restartPromise === pending) {
        this.restartPromise = null;
      }
    };
    void pending.then(clear, clear);
    return pending;
  }

  private async restartUntilCurrent(): Promise<DaemonHandle> {
    let handle: DaemonHandle;
    do {
      const generation = this.restartGeneration;
      // Mirror stop(): let an in-flight start() settle before acting. A
      // restart overlapping startup would otherwise miss the mid-boot child
      // (no pid recorded yet), null it out, and orphan the booting daemon.
      if (this.startPromise) {
        await this.startPromise.catch(() => undefined);
      }
      handle = await this.restartNow();
      if (generation === this.restartGeneration) {
        return handle;
      }
    } while (!this.stopping);
    throw new Error('daemon supervisor stopped during restart');
  }

  private async restartNow(): Promise<DaemonHandle> {
    const pid = this.currentPid ?? this.readInfo(pidfilePath())?.pid ?? null;
    if (pid !== null && this.isAlive(pid)) {
      const current = this.handle;
      if (
        !current ||
        !(await this.checkHealth(current.host, current.port)) ||
        !(await this.checkIdentity(current))
      ) {
        throw new Error(
          `daemon pid ${pid} failed identity/health verification; refusing to signal it`,
        );
      }
      if (this.child !== null && this.child.pid === pid) {
        this.endedOnPurpose.add(this.child);
      }
      this.noteStopCause('restart');
      await this.terminate(pid);
    }
    this.forget();
    this.removePidfileBestEffort();
    if (this.stopping) {
      throw new Error('daemon supervisor stopped during restart');
    }
    return this.spawnDaemon(this.resolveEntry());
  }

  private removePidfileBestEffort(): void {
    try {
      this.removePidfile(pidfilePath());
    } catch {
      // best-effort
    }
  }

  /** SIGTERM (lets Nest shutdown hooks drain), SIGKILL past the grace. */
  private async terminate(pid: number): Promise<void> {
    try {
      this.killPid(pid, 'SIGTERM');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ESRCH') {
        return;
      }
      throw err;
    }
    const deadline = Date.now() + this.shutdownGraceMs;
    while (Date.now() < deadline) {
      if (!this.isAlive(pid)) {
        return;
      }
      await delay(this.pollIntervalMs);
    }
    try {
      this.killPid(pid, 'SIGKILL');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ESRCH') {
        throw err;
      }
      return;
    }
    this.noteKilledUnresponsive(pid);
    const killDeadline = Date.now() + KILL_CONFIRM_MS;
    while (Date.now() < killDeadline) {
      if (!this.isAlive(pid)) {
        return;
      }
      await delay(this.pollIntervalMs);
    }
    throw new Error(`daemon pid ${pid} remained alive after SIGKILL`);
  }

  private async spawnDaemon(entry: string): Promise<DaemonHandle> {
    // No credential is sourced here any more. `cursor-agent` authenticates from
    // its own `~/.cursor` login, so geniro stores no Cursor key and has none to
    // hand over — the Keychain entry, this read, and the GENIRO_CURSOR_API_KEY
    // hop below it are all gone. A key the USER exported in their own shell
    // still reaches the daemon inside the `...process.env` spread below, and the
    // daemon's Cursor adapter re-injects it for its own child; nothing in this
    // process has to know about it.
    //
    // A packaged app launched from Finder inherits launchd's minimal PATH,
    // which is missing the user's CLI bin dirs — adopt the login-shell PATH
    // (onto this process, so the `...process.env` below carries it) so the
    // daemon can find `claude` / `cursor-agent`. Dev launches already run from
    // a terminal with the right PATH.
    if (app.isPackaged) {
      await adoptLoginShellPath();
    }
    // Settings cliPaths overrides ride the daemon env (GENIRO_-prefixed, so
    // they are stripped from every agent child); the daemon resolves them into
    // the spawn command for headless turns and for the handoff invocation it
    // hands back. A change in Settings applies on the next daemon spawn.
    const settings = readSettings();
    // The daemon's inspector, when the user asked for one. It has to be an
    // argv flag ahead of the entry script — node reads it at process launch,
    // so there is no way to switch this on for a daemon already running, which
    // is why flipping the setting respawns.
    //
    // The host is spelled out rather than left to node's default: a bare
    // `--inspect=<port>` binds 127.0.0.1 today, but the debugger port is the one
    // place in this app where "probably loopback" is not good enough, since
    // anything that reaches it runs arbitrary code inside the daemon.
    const inspectArgs = resolveDaemonInspect(
      settings.daemonInspect,
      app.isPackaged,
    )
      ? [`--inspect=127.0.0.1:${DAEMON_INSPECT_PORT}`]
      : [];
    const daemonArgs = [...inspectArgs, entry];
    const env = {
      ...daemonBaseEnv(process.env, app.isPackaged),
      PATH: withWellKnownDirs(process.env.PATH),
      // Run the daemon under Electron's bundled Node — no external runtime.
      ELECTRON_RUN_AS_NODE: '1',
      GENIRO_USER_DATA: app.getPath('userData'),
      // Self-shutdown window. Set HERE and nowhere else: it is the promise
      // that a UI is the only client, which is true exactly of the daemons
      // this supervisor spawns.
      GENIRO_IDLE_EXIT_MS:
        this.idleExitMs === null ? undefined : String(this.idleExitMs),
      [SYSTEM_LOCALE_ENV]: app.getSystemLocale(),
      ...cliPathsEnv(settings.cliPaths),
      // No GENIRO_PORT: the daemon owns its default port and records the
      // actual bound host + port in the pidfile, which we read back below.
    };
    // `taskpolicy` becomes the daemon (same pid) and raises its main thread only.
    if (this.platform === 'darwin' && !this.taskpolicyRefused) {
      try {
        return await this.launch(
          TASKPOLICY_PATH,
          ['-a', process.execPath, ...daemonArgs],
          env,
        );
      } catch (err) {
        if (!(err instanceof TaskpolicyRefusedError)) {
          throw err;
        }
        this.taskpolicyRefused = true;
        this.log(
          'warn',
          `starting the daemon at the ordinary priority — ${err.message}`,
        );
      }
    }
    return this.launch(process.execPath, daemonArgs, env);
  }

  private async launch(
    command: string,
    args: string[],
    env: NodeJS.ProcessEnv,
  ): Promise<DaemonHandle> {
    if (this.lastWords !== null) {
      await this.lastWords;
    }
    if (this.stopping) {
      throw new Error('daemon supervisor stopped before daemon spawn');
    }
    const wrapped = command === TASKPOLICY_PATH;
    let child: ChildProcess;
    try {
      child = this.spawn(command, args, {
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      throw wrapped ? new TaskpolicyRefusedError(String(err)) : err;
    }
    this.child = child;
    this.owned = true;
    let deadline =
      Date.now() +
      (this.compactionPending()
        ? Math.max(this.startTimeoutMs, COMPACTING_START_TIMEOUT_MS)
        : this.startTimeoutMs);
    // Chunks do not follow line boundaries, so heartbeats are read from whole
    // lines only; the echo stays chunk by chunk.
    let pending = '';
    // A step heard again, or one already passed, is no sign the start moves.
    let bootReached = -1;
    const heard = { failure: null as Error | null, stdout: false, stderr: '' };
    const memory = new MemoryFailureListener();
    const closed = new Promise<void>((resolve) => {
      child.once('close', () => resolve());
    });
    child.on('error', (err) => {
      // Without a pid nothing was spawned; with one, a live daemon stays ours.
      if (child.pid === undefined) {
        heard.failure = err;
      } else {
        this.log(
          'warn',
          `the daemon process reported an error: ${err.message}`,
        );
      }
    });
    child.stdout?.on('data', (b: Buffer) => {
      heard.stdout = true;
      process.stdout.write(`[daemon] ${b}`);
      pending += b.toString('utf8');
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        const progress = parseMigratingLine(line.trimEnd());
        const step = bootStepOf(line);
        const moving = progress !== null || step > bootReached;
        bootReached = Math.max(bootReached, step);
        if (moving && this.child === child && this.handle === null) {
          deadline = Math.max(deadline, Date.now() + this.startTimeoutMs);
          if (progress !== null) {
            this.noteMigration(progress);
          }
        }
      }
    });
    child.stderr?.on('data', (b: Buffer) => {
      if (heard.stderr.length < 4_000) {
        heard.stderr += b.toString('utf8');
      }
      memory.hear(b.toString('utf8'));
      process.stderr.write(`[daemon] ${b}`);
    });
    child.on('exit', (code, signal) => {
      if (this.child !== child) {
        return;
      }
      // Only a daemon that had come up counts: one that dies during its own
      // boot rejects the start that spawned it, and that caller — a Retry, or
      // the respawn below — is who decides what happens next.
      const wasServing = this.handle !== null;
      const servedFor = Date.now() - this.servingSince;
      this.forget();
      // Read on every exit, so a mark cannot outlive the daemon that wrote it.
      const crashed =
        child.pid !== undefined && this.consumeCrashMark(child.pid);
      // The daemon's own mark is gone now, so the next daemon learns of the
      // crash from this note instead — and must not continue what it cut off.
      // Only for one that came up: a daemon dying in its boot has reconciled
      // nothing yet, and the note still on disk is the one that describes it.
      if (crashed && wasServing) {
        this.noteStopCause('crash');
      }
      if (!wasServing || this.stopping || this.endedOnPurpose.has(child)) {
        return;
      }
      if (child.pid !== undefined) {
        const exit = { pid: child.pid, code, signal, at: new Date() };
        const aborted = signal === 'SIGABRT';
        const outOfMemory = { ...exit, outOfMemory: true };
        const heardAtExit = aborted && memory.ranOut;
        this.noteExit(heardAtExit ? outOfMemory : exit);
        if (aborted && !heardAtExit) {
          // stderr can still be unread when `exit` fires.
          this.lastWords = Promise.race([
            closed,
            delay(LAST_WORDS_WAIT_MS),
          ]).then(() => {
            this.lastWords = null;
            if (memory.ranOut) {
              this.noteExit(outOfMemory);
            }
          });
        }
      }
      // A crash SIGTERMs itself so the shutdown hooks still run, and so
      // exits exactly as the idle exit does — its mark is what tells them apart.
      if (!crashed && exitedOnRequest(code, signal)) {
        // Not a death: something asked it to stop — most often the daemon
        // ITSELF, whose idle exit is a SIGTERM at its own pid once no window
        // has been connected for its window (`GENIRO_IDLE_EXIT_MS`). Bringing
        // that back would undo the idle exit every ten minutes for as long as
        // the app sits in the Dock; the Dock's `activate` and the banner's
        // Retry start one when somebody is there to use it.
        this.log(
          'info',
          `the daemon stopped on request (code ${code ?? 'none'}, signal ${signal ?? 'none'}) — not respawning it`,
        );
        return;
      }
      this.log(
        'warn',
        `the daemon ${crashed ? 'crashed' : 'exited on its own'} (code ${code ?? 'none'}, signal ${signal ?? 'none'}) after serving for ${servedFor}ms`,
      );
      if (servedFor >= this.respawnStableMs) {
        this.respawnAttempts = 0;
      }
      this.scheduleRespawn();
    });

    try {
      return await this.awaitHealthy(
        child,
        () => deadline,
        () => heard.failure,
      );
    } catch (err) {
      if (!wrapped || this.stopping) {
        throw err;
      }
      if (heard.failure) {
        throw new TaskpolicyRefusedError(heard.failure.message);
      }
      if (TASKPOLICY_REFUSAL_CODES.includes(child.exitCode ?? 0)) {
        // Its message can arrive after the exit; unread to the end, it says nothing.
        const readToTheEnd = await Promise.race([
          closed.then(() => true),
          delay(KILL_CONFIRM_MS).then(() => false),
        ]);
        const said = TASKPOLICY_REFUSAL.exec(heard.stderr)?.[0];
        if (
          readToTheEnd &&
          said &&
          !heard.stdout &&
          this.readInfo(pidfilePath())?.pid !== child.pid
        ) {
          throw new TaskpolicyRefusedError(said);
        }
      }
      throw err;
    } finally {
      this.noteMigration(null);
    }
  }

  /** What a start shows while the daemon migrates the user's data; null otherwise. */
  getMigration(): DaemonMigrationProgress | null {
    return this.migration;
  }

  private noteMigration(progress: DaemonMigrationProgress | null): void {
    if (progress === null && this.migration === null) {
      return;
    }
    this.migration = progress;
    this.onMigrating(progress);
  }

  private async awaitHealthy(
    child: ChildProcess,
    deadline: () => number,
    spawnFailure: () => Error | null,
  ): Promise<DaemonHandle> {
    while (Date.now() < deadline()) {
      const failure = spawnFailure();
      if (failure) {
        // No `exit` follows a spawn that failed.
        if (this.child === child) {
          this.forget();
        }
        throw failure;
      }
      if (this.stopping) {
        await this.stopChild(child);
        throw new Error('daemon supervisor stopped during daemon startup');
      }
      // Only adopt the pidfile OUR child wrote (pid match) — never a stale
      // descriptor that happens to still answer /health on another port.
      const info = this.readInfo(pidfilePath());
      if (
        info &&
        info.pid === child.pid &&
        (await this.checkHealth(info.host, info.port))
      ) {
        this.handle = toHandle(info);
        this.currentPid = info.pid;
        this.servingSince = Date.now();
        return this.handle;
      }
      if (child.exitCode === DAEMON_MIGRATION_EXIT_CODE) {
        throw new DaemonMigrationFailedError(this.readMigrationError());
      }
      if (child.exitCode !== null) {
        throw new Error(
          `daemon exited during startup (code ${child.exitCode})`,
        );
      }
      await delay(this.pollIntervalMs);
    }
    await this.stopChild(child);
    if (this.child === child) {
      this.forget();
    }
    throw new Error('daemon did not become healthy within the timeout');
  }

  getHandle(): DaemonHandle | null {
    return this.handle;
  }

  /** What opens the daemon's routes for main alone, read where it stands: a handle goes to windows too. */
  mainToken(): string | null {
    const info = this.handle === null ? null : this.readInfo(pidfilePath());
    return info?.pid === this.currentPid ? (info?.mainToken ?? null) : null;
  }

  isConnected(): boolean {
    return this.handle !== null;
  }

  /**
   * Stop the daemon this app owns, for good — `cause` says why, and is what the
   * next daemon writes onto every turn this stop cuts off.
   */
  async stop(cause: Exclude<DaemonStopCause, 'crash'> = 'quit'): Promise<void> {
    this.stopping = true;
    this.cancelRespawn();
    // Awaited only when there is something to wait for: with nothing in flight
    // the SIGTERM below goes out in the same tick `stop()` was called in.
    if (this.startPromise) {
      await this.settleWithin(this.startPromise);
    }
    if (this.restartPromise) {
      await this.settleWithin(this.restartPromise);
    }
    const child = this.child;
    if (!this.owned || !child || child.exitCode !== null) {
      this.handle = null;
      this.currentPid = null;
      return;
    }
    // Only a daemon seen serving has read the previous note: one still booting
    // would lose a `crash` it has not reconciled yet under this `quit`.
    if (this.handle !== null) {
      this.noteStopCause(cause);
    }
    await this.stopChild(child);
    this.forget();
  }

  /**
   * Record why the daemon is about to go, never letting the note stand in the
   * way of the stop itself: an unwritten note costs the next boot its reason,
   * a stop that throws costs the user their quit.
   */
  private noteStopCause(cause: DaemonStopCause): void {
    try {
      this.writeStopCause(cause);
    } catch (err) {
      this.log(
        'warn',
        `could not record why the daemon stopped (${cause}): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Record how the daemon exited. A note that cannot be written must not stop
   * the exit from being handled, so a failure only logs.
   */
  private noteExit(exit: DaemonExitNote): void {
    try {
      this.writeExitNote(exit);
    } catch (err) {
      this.log(
        'warn',
        `could not record how the daemon exited (code ${exit.code ?? 'none'}, signal ${exit.signal ?? 'none'}): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Wait for an in-flight start or restart to settle — but only so long; see
   * {@link STOP_WAITS_FOR_START_MS}. Past the bound, `stop()` goes on to end
   * whatever child it can see, and the start still running finds `stopping`
   * set at its next check and ends its own.
   */
  private async settleWithin(pending: Promise<unknown>): Promise<void> {
    let expire = (): void => undefined;
    const expired = new Promise<void>((resolve) => {
      expire = resolve;
    });
    const bound = setTimeout(() => expire(), this.stopWaitMs);
    await Promise.race([pending.catch(() => undefined), expired]);
    clearTimeout(bound);
  }

  private async exitsWithin(child: ChildProcess, ms: number): Promise<boolean> {
    if (hasEnded(child)) {
      return true;
    }
    let bound: ReturnType<typeof setTimeout> | undefined;
    const exited = await Promise.race([
      new Promise<boolean>((resolve) => {
        child.once('exit', () => resolve(true));
      }),
      new Promise<boolean>((resolve) => {
        bound = setTimeout(() => resolve(false), ms);
      }),
    ]);
    clearTimeout(bound);
    return exited;
  }

  private async stopChild(child: ChildProcess): Promise<void> {
    if (hasEnded(child)) {
      return;
    }
    const exit = new Promise<boolean>((resolve) => {
      child.once('exit', () => resolve(true));
    });
    child.kill('SIGTERM');
    const exited = await Promise.race([
      exit,
      delay(this.shutdownGraceMs).then(() => false),
    ]);
    if (!exited) {
      child.kill('SIGKILL');
      if (child.pid !== undefined) {
        this.noteKilledUnresponsive(child.pid);
      }
    }
  }

  private noteKilledUnresponsive(pid: number): void {
    this.noteExit({
      pid,
      code: null,
      signal: 'SIGKILL',
      at: new Date(),
      killedAfterMs: this.shutdownGraceMs,
    });
  }
}
