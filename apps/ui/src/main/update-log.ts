import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  renameSync,
  statSync,
} from 'node:fs';
import { dirname } from 'node:path';

const MAX_BYTES = 1_000_000;

export type UpdateLogLevel = 'info' | 'warn' | 'error';

/**
 * Append one line to the update log, rotating it to `<path>.1` past `maxBytes`.
 *
 * Synchronous on purpose: the last line an update writes is at quit, after the
 * daemon has stopped and with the process about to exit.
 */
export function appendUpdateLog(
  path: string,
  level: UpdateLogLevel,
  message: string,
  context: Record<string, string> = {},
  { now = new Date(), maxBytes = MAX_BYTES } = {},
): void {
  const fields = Object.entries(context)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join(' ');
  const line = `${now.toISOString()} ${level.toUpperCase().padEnd(5)} ${message.replace(/\s*\n\s*/g, ' ')}${fields ? ` ${fields}` : ''}\n`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    try {
      if (statSync(path).size + line.length > maxBytes) {
        renameSync(path, `${path}.1`);
      }
    } catch {
      // No log yet.
    }
    appendFileSync(path, line, { mode: 0o600 });
    chmodSync(path, 0o600);
  } catch {
    // A diagnostic must never become the failure.
  }
}
