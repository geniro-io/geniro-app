import type { DaemonHandle } from '../shared/contracts';
import { daemonPostRead } from './daemon-call';

/**
 * Which of these ids the daemon calls finished: `ids` are sent under `asked`
 * and read back from `answered`. Null when it could not answer, which every
 * caller reads as "collect nothing". The reply is untrusted JSON, and an id
 * nobody asked about is dropped: acting on it would collect a worktree nobody
 * asked about.
 */
export async function readFinishedIds(
  handle: DaemonHandle,
  path: string,
  fields: { asked: string; answered: string },
  ids: readonly string[],
  timeoutMs?: number,
): Promise<ReadonlySet<string> | null> {
  try {
    const body = await daemonPostRead<Record<string, unknown> | null>(
      handle,
      path,
      { [fields.asked]: ids },
      timeoutMs,
    );
    const answered = body?.[fields.answered];
    if (!Array.isArray(answered)) {
      return null;
    }
    const asked = new Set(ids);
    return new Set(
      answered.filter(
        (id): id is string => typeof id === 'string' && asked.has(id),
      ),
    );
  } catch {
    return null;
  }
}
