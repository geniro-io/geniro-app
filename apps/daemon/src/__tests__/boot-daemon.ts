import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { inject } from 'vitest';

import type { DaemonInfo } from '../utils/handshake';

export const BOOT_TIMEOUT_MS = 90_000;
const OUTPUT_TAIL = 3000;
/** How long a daemon may take to leave on SIGTERM before it is killed. */
export const STOP_TIMEOUT_MS = 20_000;

/** Every daemon spawned and not yet gone, so a cleanup reaches one still booting. */
const running = new Set<ChildProcess>();

export interface BootedDaemon {
  child: ChildProcess;
  info: DaemonInfo;
  /** Everything the daemon printed so far, both streams. */
  output(): string;
}

/** How an entry point of the daemon compiled for this run (`compiled-daemon.ts`) is launched. */
function compiledLaunch(
  entry: string,
  env: Record<string, string>,
): { args: string[]; options: { cwd: string; env: NodeJS.ProcessEnv } } {
  const cwd = inject('compiledDaemonDir');
  return {
    args: [join(cwd, 'dist', entry)],
    options: {
      cwd,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        NODE_ENV: 'development',
        // MikroORM looks for entities in `.ts` files wherever it is set.
        VITEST: undefined,
        ...env,
      },
    },
  };
}

/**
 * Seeds `userData` the way `pnpm --filter @geniro/daemon seed` does, with the
 * stand scenarios named, filed under `cwd`.
 */
export function seedProfile(
  userData: string,
  scenarios: readonly string[],
  cwd: string,
): void {
  const { args, options } = compiledLaunch('db/seed.js', {
    GENIRO_USER_DATA: userData,
    GENIRO_SEED_SCENARIOS: scenarios.join(','),
    GENIRO_SEED_CWD: cwd,
    // No one watches a test's profile, and a run cut short would leave the
    // process writing into it.
    GENIRO_SEED_NO_PROCESSES: '1',
  });
  const seeded = spawnSync(process.execPath, args, {
    ...options,
    encoding: 'utf8',
  });
  if (seeded.status !== 0) {
    throw new Error(
      `seed failed (${seeded.status}):\n${`${seeded.stdout}${seeded.stderr}`.slice(-OUTPUT_TAIL)}`,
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
  let output = '';
  const { args, options } = compiledLaunch('main.js', {
    GENIRO_USER_DATA: userData,
    GENIRO_PORT: '',
    // An orphan left by a killed test worker shuts itself down.
    GENIRO_IDLE_EXIT_MS: '60000',
    GENIRO_API_DOCS: String(apiDocs),
    ...env,
  });
  const child = spawn(process.execPath, args, {
    ...options,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.add(child);
  child.once('exit', () => running.delete(child));
  child.once('error', () => running.delete(child));
  child.stdout?.on('data', (chunk: Buffer) => (output += String(chunk)));
  child.stderr?.on('data', (chunk: Buffer) => (output += String(chunk)));
  if (unreadOutput) {
    child.stdout?.destroy();
    child.stderr?.destroy();
  }
  const isReady = (): boolean =>
    unreadOutput
      ? existsSync(join(userData, 'daemon.json'))
      : output.includes('GENIRO_DAEMON_READY');

  await new Promise<void>((resolve, reject) => {
    const settle = (error: Error | null) => {
      clearInterval(poll);
      clearTimeout(timer);
      // Detached once ready, so a case's own stop is not read as a failed boot.
      child.off('exit', onExit);
      child.off('error', onError);
      if (error) {
        void stopDaemon(child).then(() => reject(error));
      } else {
        resolve();
      }
    };
    const poll = setInterval(() => {
      if (isReady()) {
        settle(null);
      }
    }, 100);
    const timer = setTimeout(
      () =>
        settle(
          new Error(
            `daemon never became ready:\n${output.slice(-OUTPUT_TAIL)}`,
          ),
        ),
      BOOT_TIMEOUT_MS,
    );
    const onExit = (code: number | null) =>
      settle(
        new Error(
          `daemon exited (${code}) during boot:\n${output.slice(-OUTPUT_TAIL)}`,
        ),
      );
    const onError = (error: Error) => settle(error);
    child.once('exit', onExit);
    child.once('error', onError);
  });

  return {
    child,
    info: JSON.parse(
      readFileSync(join(userData, 'daemon.json'), 'utf8'),
    ) as DaemonInfo,
    output: () => output,
  };
}

/** SIGTERMs a daemon and waits for it to exit, killing one that will not. */
export async function stopDaemon(child: ChildProcess): Promise<void> {
  if (!running.has(child)) {
    return;
  }
  const exited = new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
  });
  child.kill('SIGTERM');
  const kill = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT_MS);
  await exited;
  clearTimeout(kill);
}

/** Stops every daemon this worker spawned and that still runs, one still booting included. */
export async function stopDaemons(): Promise<void> {
  await Promise.all([...running].map(stopDaemon));
}
