import { type ChildProcess, spawn } from 'node:child_process';

import type { CliResult } from './pull-requests';

/** How long what a program started may outlive it before the rest of its group is killed. */
export const GROUP_GRACE_MS = 2_000;

/** So many empty answers in a row end a sweep: the rest would only wait on the same Keychain or network. */
export const EMPTY_ANSWERS_TO_STOP = 2;

/** Signals every process of the group that `child`, started `detached`, leads. */
export function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    if (child.pid !== undefined) {
      process.kill(-child.pid, signal);
    }
  } catch {
    // The group ended meanwhile.
  }
}

/**
 * Runs `gh` or `glab` and leaves nothing of it behind: whatever it started, such
 * as the `security` that reads its login, is killed soon after it exits. Never
 * throws; a failed run still carries whatever it printed.
 *
 * A run past its deadline is answered at once and only asked to end, again until
 * it does. It is never killed: `gh` ignores the request while it renews its
 * login, and killed then it would lose it.
 */
export function runCli(
  binary: string,
  args: readonly string[],
  options: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    timeout: number;
    /** Bytes of one stream. */
    maxBuffer: number;
  },
): Promise<CliResult> {
  const said = { stdout: '', stderr: '' };
  return new Promise<CliResult>((resolve) => {
    const child = spawn(binary, [...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let asking: ReturnType<typeof setInterval> | undefined;
    const stop = (ended: 'failed' | 'cut-off'): void => {
      clearTimeout(deadline);
      child.kill('SIGTERM');
      asking = setInterval(() => child.kill('SIGTERM'), GROUP_GRACE_MS);
      resolve({ ...said, ended });
    };
    const deadline = setTimeout(() => stop('cut-off'), options.timeout);
    // Before the streams are touched: a spawn out of file descriptors has none.
    child.on('error', () => {
      clearTimeout(deadline);
      resolve({ ...said, ended: 'failed' });
    });
    for (const name of ['stdout', 'stderr'] as const) {
      let bytes = 0;
      child[name].setEncoding('utf8');
      child[name].on('data', (chunk: string) => {
        if (asking !== undefined) {
          return;
        }
        bytes += Buffer.byteLength(chunk);
        if (bytes > options.maxBuffer) {
          stop('failed');
          return;
        }
        said[name] += chunk;
      });
    }
    child.on('exit', () => {
      clearTimeout(deadline);
      setTimeout(() => {
        signalGroup(child, 'SIGKILL');
        child.stdout.destroy();
        child.stderr.destroy();
      }, GROUP_GRACE_MS);
    });
    child.on('close', (code) => {
      clearInterval(asking);
      resolve(code === 0 ? said : { ...said, ended: 'failed' });
    });
  }).catch(() => ({ ...said, ended: 'failed' as const }));
}
