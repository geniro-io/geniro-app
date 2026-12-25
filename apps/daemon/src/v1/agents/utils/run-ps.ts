import { execFile } from 'node:child_process';

/**
 * How long a listing may take before it is abandoned, counted only while the
 * event loop turns. `ps` on a busy laptop answers in single-digit
 * milliseconds; anything near this is a machine in trouble, and no readout or
 * reap is worth waiting longer for.
 */
const PS_TIMEOUT_MS = 4_000;
/** How often the wait on `ps` is counted. */
const PS_TICK_MS = 100;

const DEFAULT_MAX_BUFFER = 16 * 1024 * 1024;

/**
 * One `ps` read, or null when it failed, timed out or overflowed.
 *
 * Always under the C locale: `lstart` is printed in the user's language
 * (`вторник, 13 октября 2026 г.`) and `%cpu` in their decimal format, and a
 * parser that skips what it cannot read would turn a Russian or German locale
 * into an empty process table without a word.
 */
export function runPs(
  args: readonly string[],
  maxBuffer: number = DEFAULT_MAX_BUFFER,
  timeoutMs: number = PS_TIMEOUT_MS,
): Promise<string | null> {
  return new Promise((resolve) => {
    let clock: NodeJS.Timeout | undefined;
    let listenedMs = 0;
    let answered = false;
    const child = execFile(
      'ps',
      [...args],
      { maxBuffer, env: { ...process.env, LC_ALL: 'C' } },
      (error, out) => {
        answered = true;
        clearInterval(clock);
        resolve(error ? null : out);
      },
    );
    // Not `execFile`'s `timeout`: that also runs out while a blocked daemon has
    // the answer waiting unread, and killing then throws the output away.
    if (timeoutMs > 0 && !answered) {
      clock = setInterval(() => {
        listenedMs += PS_TICK_MS;
        if (listenedMs >= timeoutMs) {
          clearInterval(clock);
          child.kill();
        }
      }, PS_TICK_MS);
    }
  });
}
