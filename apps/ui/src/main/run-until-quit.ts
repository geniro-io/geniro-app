import { spawn } from 'node:child_process';

/**
 * Runs its arguments, and ends the whole process group once file descriptor 3
 * closes: asked first, killed 2 s later.
 */
export const UNTIL_CLOSED = `
w=$( (
  read -r _ <&3
  trap '' TERM
  kill -TERM 0
  sleep 2
  kill -KILL 0
) >/dev/null 2>&1 & echo $! )
"$@" 3<&-
s=$?
kill "$w" 2>/dev/null
exit $s`;

/**
 * Runs a program that must not outlive this app, however the app ends, a crash
 * included: what it and its children were writing would else land in what the
 * next start makes. This process holds the other end of descriptor 3, which the
 * system closes with it. Past `timeout` it is ended the same way, and the
 * failure names `doing`.
 */
export function runUntilQuit(
  file: string,
  args: readonly string[],
  {
    cwd,
    env,
    input = '',
    timeout,
    doing,
  }: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    input?: string;
    timeout: number;
    /** What ran out of time, as the start of a sentence. */
    doing: string;
  },
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('/bin/sh', ['-c', UNTIL_CLOSED, 'sh', file, ...args], {
      cwd,
      env,
      stdio: ['pipe', 'ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let stderr = '';
    let late = false;
    const deadline = setTimeout(() => {
      late = true;
      child.stdio[3]?.destroy();
    }, timeout);
    child.on('error', (error) => {
      clearTimeout(deadline);
      reject(error);
    });
    // A program that ends before reading its input is reported by its exit.
    child.stdin?.on('error', () => {});
    child.stdio[3]?.on('error', () => {});
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-1_000_000);
    });
    child.stdin?.end(input);
    child.on('close', (code) => {
      clearTimeout(deadline);
      if (late) {
        reject(timedOut(doing, timeout));
      } else if (code === 0) {
        resolve();
      } else {
        reject(
          Object.assign(new Error(`${file} exited ${code}: ${stderr}`), {
            stderr,
          }),
        );
      }
    });
  });
}

/** The failure of what was cut off at its deadline: nothing it wrote says so. */
export function timedOut(doing: string, timeout: number): Error {
  return new Error(`${doing} did not finish in ${timeout / 60_000} minutes`);
}
