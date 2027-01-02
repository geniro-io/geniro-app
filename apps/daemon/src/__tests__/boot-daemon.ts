import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, inject } from 'vitest';

import {
  HEARTBEAT_MS,
  withHeartbeatLimit,
  withinHeartbeats,
} from '../../../../vitest.test-limit';
import type { DaemonInfo } from '../utils/handshake';

/** How long a boot may take, counted in this worker's heartbeats (`withinHeartbeats`). */
export const BOOT_TIMEOUT_MS = 90_000;
const OUTPUT_TAIL = 3000;
/** How long a daemon may take to leave on SIGTERM, counted the same way, before it is killed. */
export const STOP_TIMEOUT_MS = 20_000;
/** How long a killed daemon may take to be gone, counted the same way. */
const KILL_TIMEOUT_MS = 5_000;
/** How long a seed may take, counted the same way. */
const SEED_TIMEOUT_MS = 90_000;
/** Longer than the waits a hook makes in turn, so each one's own failure is the one reported. */
const HOOK_TIMEOUT_MS = 2 * (BOOT_TIMEOUT_MS + STOP_TIMEOUT_MS);

type Hook = () => Promise<void>;

/** A hook that boots or stops a daemon: its worker's heartbeats end it, not a clock. */
const bounded = (hook: Hook): Hook => withHeartbeatLimit(HOOK_TIMEOUT_MS, hook);

export const beforeAllDaemon = (hook: Hook): void => {
  beforeAll(bounded(hook), 0);
};
export const afterAllDaemon = (hook: Hook): void => {
  afterAll(bounded(hook), 0);
};
export const afterEachDaemon = (hook: Hook): void => {
  afterEach(bounded(hook), 0);
};

/** Every child spawned here and not yet gone, so a cleanup reaches one still booting or seeding. */
const running = new Set<ChildProcess>();

export interface BootedDaemon {
  child: ChildProcess;
  info: DaemonInfo;
  /** Everything the daemon printed so far, both streams. */
  output(): string;
}

/** The home folder of a daemon booted on `userData`: never the developer's own. */
export const homeOf = (userData: string): string => join(userData, 'home');

/**
 * Spawns an entry point of the daemon compiled for this run
 * (`compiled-daemon.ts`), tracked until it is gone and keeping what it prints.
 */
function spawnCompiled(
  entry: string,
  env: Record<string, string> & { GENIRO_USER_DATA: string },
): { child: ChildProcess; output(): string } {
  const cwd = inject('compiledDaemonDir');
  const home = homeOf(env.GENIRO_USER_DATA);
  mkdirSync(home, { recursive: true });
  const child = spawn(process.execPath, [join(cwd, 'dist', entry)], {
    cwd,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'development',
      // MikroORM looks for entities in `.ts` files wherever it is set.
      VITEST: undefined,
      // A daemon writes rules and settings into the home folder it runs in.
      HOME: home,
      CLAUDE_CONFIG_DIR: undefined,
      CODEX_HOME: undefined,
      CURSOR_CONFIG_DIR: undefined,
      CURSOR_DATA_DIR: undefined,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  running.add(child);
  child.once('exit', () => running.delete(child));
  child.once('error', () => running.delete(child));
  child.stdout?.on('data', (chunk: Buffer) => (output += String(chunk)));
  child.stderr?.on('data', (chunk: Buffer) => (output += String(chunk)));
  return { child, output: () => output };
}

/**
 * Seeds `userData` the way `pnpm --filter @geniro/daemon seed` does, with the
 * stand scenarios named, filed under `cwd`.
 */
export async function seedProfile(
  userData: string,
  scenarios: readonly string[],
  cwd: string,
): Promise<void> {
  const { child, output } = spawnCompiled('db/seed.js', {
    GENIRO_USER_DATA: userData,
    GENIRO_SEED_SCENARIOS: scenarios.join(','),
    GENIRO_SEED_CWD: cwd,
    // No one watches a test's profile, and a run cut short would leave the
    // process writing into it.
    GENIRO_SEED_NO_PROCESSES: '1',
  });
  let status: number | null = null;
  // `close` rather than `exit`: by then everything it printed has arrived.
  const closed = new Promise<void>((resolve, reject) => {
    child.once('close', (code) => {
      status = code;
      resolve();
    });
    child.once('error', reject);
  });
  try {
    await withinHeartbeats(
      () => closed,
      SEED_TIMEOUT_MS,
      HEARTBEAT_MS,
      (error) => {
        error.message = `seed never finished:\n${output().slice(-OUTPUT_TAIL)}`;
      },
    );
  } catch (error) {
    // The seed's own failure is the one to report.
    await stopDaemon(child).catch(() => undefined);
    throw error;
  }
  if (status !== 0) {
    throw new Error(
      `seed failed (${status}):\n${output().slice(-OUTPUT_TAIL)}`,
    );
  }
}

/**
 * Spawns the REAL daemon, compiled from source for this run the way its build
 * compiles it, on `userData`, and resolves once it prints
 * `GENIRO_DAEMON_READY`. A child process rather than an in-suite container: the
 * suite's transform carries no decorator metadata, and the build's does. It
 * renders no OpenAPI document unless `apiDocs` asks for it. `env` is laid over
 * the launch's own, as the supervisor's settings (`GENIRO_CLI_PATHS`) or a
 * stand's switch would be. `unreadOutput` closes both of its output pipes at
 * the spawn, as a desktop app that died does; readiness is then its pidfile.
 */
export async function bootDaemon(
  userData: string,
  env: Record<string, string> = {},
  {
    unreadOutput = false,
    apiDocs = false,
  }: { unreadOutput?: boolean; apiDocs?: boolean } = {},
): Promise<BootedDaemon> {
  // A test past its timeout runs on: it must not boot onto a profile its
  // cleanup removed, which the daemon would only create again.
  if (!existsSync(userData)) {
    throw new Error(`no profile to boot at ${userData}`);
  }
  const { child, output } = spawnCompiled('main.js', {
    GENIRO_USER_DATA: userData,
    GENIRO_PORT: '',
    // An orphan left by a killed test worker shuts itself down. Requests do not
    // count as use, so this outlasts every spec file.
    GENIRO_IDLE_EXIT_MS: '600000',
    GENIRO_API_DOCS: String(apiDocs),
    ...env,
  });
  if (unreadOutput) {
    child.stdout?.destroy();
    child.stderr?.destroy();
  }
  const isReady = (): boolean =>
    unreadOutput
      ? existsSync(join(userData, 'daemon.json'))
      : output().includes('GENIRO_DAEMON_READY');

  let poll: NodeJS.Timeout | undefined;
  let onExit: (code: number | null) => void = () => undefined;
  let onError: (error: Error) => void = () => undefined;
  const ready = new Promise<void>((resolve, reject) => {
    poll = setInterval(() => {
      if (isReady()) {
        resolve();
      }
    }, 100);
    onExit = (code) =>
      reject(
        new Error(
          `daemon exited (${code}) during boot:\n${output().slice(-OUTPUT_TAIL)}`,
        ),
      );
    onError = reject;
    child.once('exit', onExit);
    child.once('error', onError);
  });
  // Detached once ready, so a case's own stop is not read as a failed boot.
  const detach = (): void => {
    clearInterval(poll);
    child.off('exit', onExit);
    child.off('error', onError);
  };
  try {
    await withinHeartbeats(
      () => ready,
      BOOT_TIMEOUT_MS,
      HEARTBEAT_MS,
      (error) => {
        error.message = `daemon never became ready:\n${output().slice(-OUTPUT_TAIL)}`;
      },
    );
  } catch (error) {
    detach();
    // The boot's own failure is the one to report, a stuck daemon or not.
    await stopDaemon(child).catch(() => undefined);
    throw error;
  }
  detach();

  return {
    child,
    info: JSON.parse(
      readFileSync(join(userData, 'daemon.json'), 'utf8'),
    ) as DaemonInfo,
    output,
  };
}

/**
 * SIGTERMs a daemon and waits for its exit. One still running after
 * `STOP_TIMEOUT_MS` of this worker's heartbeats is killed and the stop fails:
 * a slow exit on a busy machine passes, a daemon that never leaves does not.
 */
export async function stopDaemon(child: ChildProcess): Promise<void> {
  if (!running.has(child)) {
    return;
  }
  const exited = new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
  });
  child.kill('SIGTERM');
  try {
    await withinHeartbeats(() => exited, STOP_TIMEOUT_MS, HEARTBEAT_MS);
  } catch {
    child.kill('SIGKILL');
    // Gone before the caller removes the profile it runs on.
    await withinHeartbeats(
      () => exited,
      KILL_TIMEOUT_MS,
      HEARTBEAT_MS,
      (error) => {
        error.message = `daemon ${child.pid} did not leave even on SIGKILL: ${error.message}`;
      },
    );
    throw new Error(
      `daemon ${child.pid} was still running ${STOP_TIMEOUT_MS} ms of heartbeats after SIGTERM, and was killed`,
    );
  }
}

/** Stops every child this worker spawned here and that still runs, one still booting included. */
export async function stopDaemons(): Promise<void> {
  const stopped = await Promise.allSettled([...running].map(stopDaemon));
  const failed = stopped.find((stop) => stop.status === 'rejected');
  if (failed !== undefined) {
    throw failed.reason;
  }
}
