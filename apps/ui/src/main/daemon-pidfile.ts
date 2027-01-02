import {
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';

import type { DaemonMigration } from '../shared/contracts';

/**
 * Reader side of the daemon handshake. The daemon (apps/daemon) is the
 * source of truth — it owns the bind defaults, writes this file, and stamps the
 * actual host + port into it. The UI discovers the daemon solely by reading
 * the file here; it shares no constants with the daemon. The one value both
 * sides must agree on is {@link PIDFILE_NAME} — it is the bootstrap rendezvous
 * point and cannot be fetched over HTTP (you need it to find the port first).
 * It MUST stay identical to the daemon's `DAEMON_PIDFILE_NAME`.
 */
export const PIDFILE_NAME = 'daemon.json';
/** TWIN: the daemon's `DAEMON_LOCK_FILE_NAME` in `apps/daemon/src/utils/instance-lock.ts`. */
export const DAEMON_LOCK_NAME = 'daemon.lock';
export const DAEMON_LOOPBACK_HOST = '127.0.0.1';

/**
 * The daemon's note that it is exiting by a CRASH: its crash guards write the
 * dying pid here, then SIGTERM themselves so the shutdown hooks run — which
 * makes a crash exit look exactly like the idle exit.
 *
 * TWIN: the daemon's `DAEMON_CRASH_MARK_NAME` in `apps/daemon/src/utils/handshake.ts`.
 */
export const DAEMON_CRASH_MARK_NAME = 'daemon-crashed';

/**
 * The note that the next daemon start compacts the database before it serves
 * anything (Settings → Storage) — the start the supervisor then waits longer
 * for.
 *
 * TWIN: the daemon's `COMPACTION_MARKER_FILE` in
 * `apps/daemon/src/v1/storage/utils/storage-layout.ts`.
 */
export const DAEMON_COMPACTION_MARK_NAME = 'compact-on-start';

/**
 * Whether the daemon at `pid` left a crash mark at `path`, removing the mark
 * either way — one naming another pid is a leftover from an earlier daemon.
 */
export function consumeCrashMark(path: string, pid: number): boolean {
  let marked: string;
  try {
    marked = readFileSync(path, 'utf8').trim();
  } catch {
    return false;
  }
  rmSync(path, { force: true });
  return marked === String(pid);
}

/**
 * Where this app writes WHY it is about to stop the daemon — or, after a crash,
 * why the next one is starting — for that next daemon's boot reconcile, which
 * marks every turn it finds cut off with the cause.
 *
 * TWIN PARSER: the daemon's `DAEMON_STOP_CAUSE_NAME` in
 * `apps/daemon/src/utils/handshake.ts`, read by `consumeStopCause` in
 * `apps/daemon/src/utils/stop-cause.ts`, whose `DAEMON_STOP_CAUSES` must hold
 * every word of {@link DaemonStopCause}.
 */
export const DAEMON_STOP_CAUSE_NAME = 'daemon-stop-cause';

export type DaemonStopCause = 'quit' | 'self-update' | 'restart' | 'crash';

/** The causes a quit of the app records — every other one is the supervisor's own. */
export type DaemonQuitCause = Extract<DaemonStopCause, 'quit' | 'self-update'>;

/**
 * Record why the daemon is stopping, replacing any earlier note.
 *
 * Written only right before a signal this app actually sends, or a respawn
 * after a crash: a note left behind by a stop that never happened would
 * describe the next SIGKILL as a deliberate stop. Staged and renamed, so the
 * daemon never reads half a word.
 */
export function writeStopCause(path: string, cause: DaemonStopCause): void {
  writeNoteFile(path, cause);
}

/**
 * Stage a note next to its target and rename it in, so a reader never sees
 * half of it.
 */
function writeNoteFile(path: string, body: string): void {
  const staged = `${path}.${process.pid}.tmp`;
  // Exclusive, so a leftover at the staging name is replaced rather than
  // written through — and 0600 applies to the file actually renamed in.
  rmSync(staged, { force: true });
  writeFileSync(staged, body, { mode: 0o600, flag: 'wx' });
  renameSync(staged, path);
}

/**
 * Where an owned daemon's exit is noted when the app did not end it: the next
 * daemon's boot names the turns that exit cut off.
 *
 * TWIN PARSER: the daemon's `DAEMON_EXIT_NOTE_NAME` in `apps/daemon/src/utils/handshake.ts`,
 * read by `consumeExitNote` in `apps/daemon/src/utils/previous-stop.ts`.
 */
export const DAEMON_EXIT_NOTE_NAME = 'daemon-exit.json';

export interface DaemonExitNote {
  pid: number;
  code: number | null;
  signal: NodeJS.Signals | null;
  at: Date;
  killedAfterMs?: number;
  outOfMemory?: boolean;
}

export function writeExitNote(path: string, exit: DaemonExitNote): void {
  writeNoteFile(
    path,
    JSON.stringify({
      pid: exit.pid,
      code: exit.code,
      signal: exit.signal,
      at: exit.at.toISOString(),
      killedAfterMs: exit.killedAfterMs ?? null,
      ...(exit.outOfMemory === true ? { outOfMemory: true } : {}),
    }),
  );
}

const MAX_TCP_PORT = 65535;

/** On-disk daemon descriptor written by the daemon (mirror of its shape). */
export interface DaemonInfo {
  pid: number;
  host: string;
  port: number;
  token: string;
  /** Main's own, beside {@link token}; no handle carries it to a window. Null from a daemon that has none. */
  mainToken: string | null;
  version: string;
  /** The entry script the running daemon started from, as it looked then. */
  entry: DaemonEntryStamp;
  /**
   * When the daemon PROCESS started, epoch ms.
   *
   * Compared against the kernel's own answer before signalling the pid — a
   * recycled pid is otherwise indistinguishable from the daemon.
   */
  pidStartedAtMs: number;
  startedAt: string;
}

/** How an entry script looked when a daemon started from it. */
export interface DaemonEntryStamp {
  path: string;
  mtimeMs: number | null;
  size: number | null;
}

/**
 * Stamp an entry script the same way the daemon stamps its own.
 *
 * TWIN PARSER: `apps/daemon/src/utils/handshake.ts` `stampEntry` produces the
 * value this compares against. The two apps share no code — the pidfile is the
 * whole contract, and this file is deliberately its reader-side mirror (see the
 * header) — so the mtime+size choice must be changed on both sides together or
 * every daemon reads as a different build and is restarted on every launch.
 *
 * `statFile` is a parameter for one reason only: to keep this signature
 * identical to the twin's, so the two read as the same function. Every caller
 * passes `statSync`.
 */
export function stampEntry(
  path: string,
  statFile: (path: string) => { mtimeMs: number; size: number },
): DaemonEntryStamp {
  try {
    const stats = statFile(path);
    return { path, mtimeMs: stats.mtimeMs, size: stats.size };
  } catch {
    return { path, mtimeMs: null, size: null };
  }
}

function parseEntryStamp(raw: unknown): DaemonEntryStamp | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const v = raw as Record<string, unknown>;
  if (typeof v.path !== 'string' || v.path.length === 0) {
    return null;
  }
  const num = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;
  return { path: v.path, mtimeMs: num(v.mtimeMs), size: num(v.size) };
}

/** Whether a process id could ever name a real running process. */
export function isPlausiblePid(pid: number): boolean {
  return Number.isInteger(pid) && pid > 0;
}

function isValidPort(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_TCP_PORT
  );
}

/**
 * Validate an untrusted (parsed-JSON) value as a {@link DaemonInfo}. A corrupt
 * or stale pidfile (missing host, non-positive pid, unbindable port) must not
 * round-trip as valid — the supervisor would otherwise adopt a daemon that
 * isn't there.
 */
export function parseDaemonInfo(raw: unknown): DaemonInfo | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const v = raw as Record<string, unknown>;
  const entry = parseEntryStamp(v.entry);
  if (
    typeof v.pid === 'number' &&
    Number.isInteger(v.pid) &&
    v.pid > 0 &&
    v.host === DAEMON_LOOPBACK_HOST &&
    isValidPort(v.port) &&
    typeof v.token === 'string' &&
    v.token.length > 0 &&
    typeof v.version === 'string' &&
    entry !== null &&
    typeof v.pidStartedAtMs === 'number' &&
    Number.isFinite(v.pidStartedAtMs) &&
    typeof v.startedAt === 'string'
  ) {
    return {
      pid: v.pid,
      host: v.host,
      port: v.port,
      token: v.token,
      mainToken: typeof v.mainToken === 'string' ? v.mainToken : null,
      version: v.version,
      entry,
      pidStartedAtMs: v.pidStartedAtMs,
      startedAt: v.startedAt,
    };
  }
  return null;
}

/** Read and shape-validate the pidfile at `path`; null if absent or malformed. */
export function readLockStartTime(path: string, pid: number): number | null {
  try {
    const held = JSON.parse(readFileSync(path, 'utf8')) as {
      pid?: unknown;
      startedAt?: unknown;
    };
    return held.pid === pid && typeof held.startedAt === 'number'
      ? held.startedAt
      : null;
  } catch {
    return null;
  }
}

export function readDaemonInfo(path: string): DaemonInfo | null {
  if (!existsSync(path)) {
    return null;
  }
  try {
    return parseDaemonInfo(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return null;
  }
}

/**
 * The daemon prints this before each migration step, followed by a JSON
 * {@link DaemonMigrationProgress}: each line is a heartbeat of a start that is
 * still moving.
 *
 * TWIN PARSER: the daemon's `MIGRATING_LINE_PREFIX` in
 * `apps/daemon/src/v1/migrations/migrations.types.ts`.
 */
export const DAEMON_MIGRATING_PREFIX = 'GENIRO_DAEMON_MIGRATING';

/**
 * The daemon prints this as each boot step completes: a heartbeat of a start
 * that is still moving.
 *
 * TWIN PARSER: the daemon's `BOOTING_LINE_PREFIX` and `BOOT_STEPS` in
 * `apps/daemon/src/utils/boot-progress.ts`.
 */
export const DAEMON_BOOTING_PREFIX = 'GENIRO_DAEMON_BOOTING';
export const DAEMON_BOOT_STEPS: readonly string[] = [
  'locked',
  'modules',
  'migrations',
  'schema',
  'compaction',
  'text-indexes',
  'interrupted-runs',
  'team-ledger',
];

/** Where a line's boot step stands in the boot, or -1 for any other line. */
export function bootStepOf(line: string): number {
  const prefix = `${DAEMON_BOOTING_PREFIX} `;
  return line.startsWith(prefix)
    ? DAEMON_BOOT_STEPS.indexOf(line.slice(prefix.length).trimEnd())
    : -1;
}

/**
 * The daemon's exit code when a migration step failed.
 *
 * TWIN: the daemon's `MIGRATION_FAILED_EXIT_CODE`.
 */
export const DAEMON_MIGRATION_EXIT_CODE = 78;

/**
 * `<userData>/` file the daemon writes when a migration failed.
 *
 * TWIN PARSER: the daemon's `MIGRATION_ERROR_FILE` and `MigrationErrorReport`.
 */
export const DAEMON_MIGRATION_ERROR_NAME = 'migration-error.json';

export type DaemonMigrationProgress = DaemonMigration;

export interface DaemonMigrationError extends DaemonMigrationProgress {
  /** `database` was rolled back whole; `files` ran after the database committed. Null when the report did not say. */
  kind: 'database' | 'files' | null;
  message: string;
  backupDir: string | null;
}

function isProgress(raw: unknown): raw is DaemonMigrationProgress {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const { id, step, of } = raw as Record<string, unknown>;
  return (
    typeof id === 'string' &&
    Number.isInteger(step) &&
    Number.isInteger(of) &&
    (step as number) >= 1 &&
    (step as number) <= (of as number)
  );
}

/** The progress a stdout line carries, or null for any other line. */
export function parseMigratingLine(
  line: string,
): DaemonMigrationProgress | null {
  const prefix = `${DAEMON_MIGRATING_PREFIX} `;
  if (!line.startsWith(prefix)) {
    return null;
  }
  try {
    const raw: unknown = JSON.parse(line.slice(prefix.length));
    return isProgress(raw) ? { id: raw.id, step: raw.step, of: raw.of } : null;
  } catch {
    return null;
  }
}

/** The daemon's report of its failed migration, or null when it left none it could read. */
export function readMigrationError(path: string): DaemonMigrationError | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!isProgress(raw)) {
      return null;
    }
    const { kind, message, backupDir } = raw as unknown as Record<
      string,
      unknown
    >;
    return {
      id: raw.id,
      step: raw.step,
      of: raw.of,
      kind: kind === 'database' || kind === 'files' ? kind : null,
      message: typeof message === 'string' ? message : '',
      backupDir: typeof backupDir === 'string' ? backupDir : null,
    };
  } catch {
    return null;
  }
}
