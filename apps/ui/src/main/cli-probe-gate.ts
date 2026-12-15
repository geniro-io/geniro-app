import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { createLimit } from './concurrency-limit';

const execFileAsync = promisify(execFile);

/** One detection asks about a dozen probe children, so a window coming back would start them all at once. */
export const CLI_PROBE_CONCURRENCY = 2;

export const PROBE_TIMEOUT_MS = 5000;

/** Wrap only the child itself, never a wait on another probe. */
export const inProbeSlot = createLimit(CLI_PROBE_CONCURRENCY, {
  oldestFirst: true,
});

/** SIGKILL at the deadline: a child that ignores SIGTERM would keep its slot for good. */
export function execProbe(
  path: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<{ stdout: string; stderr: string }> {
  return inProbeSlot(() =>
    execFileAsync(path, [...args], {
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
      env,
    }),
  );
}
