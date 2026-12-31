import type { DaemonHandle } from '../shared/contracts';
import { isTriggerStart } from './trigger-conductor';

/** How long the daemon may take to answer before the question is dropped. */
const FETCH_TIMEOUT_MS = 10_000;

/**
 * Which of these fires' work is finished, a schedule's and a message's alike,
 * each asked of the part of the daemon that knows it — or null when none could
 * answer, which every caller reads as "collect nothing".
 */
export async function readFinishedFires(
  handle: DaemonHandle,
  fireIds: readonly string[],
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<ReadonlySet<string> | null> {
  const started = fireIds.filter(isTriggerStart);
  const scheduled = fireIds.filter((id) => !isTriggerStart(id));
  const answers = await Promise.all([
    scheduled.length === 0
      ? null
      : readFinished(handle, 'schedules', 'fireIds', scheduled, timeoutMs),
    started.length === 0
      ? null
      : readFinished(handle, 'triggers', 'startIds', started, timeoutMs),
  ]);
  const heard = answers.filter((answer) => answer !== null);
  return heard.length === 0
    ? null
    : new Set(heard.flatMap((answer) => [...answer]));
}

/**
 * TWIN PARSER: the replies of `POST /v1/schedules/worktrees/finished` and
 * `POST /v1/triggers/worktrees/finished` in the daemon. This process imports no
 * daemon source, so they are read defensively rather than typed, as
 * `finished-tasks.ts` does.
 */
async function readFinished(
  handle: DaemonHandle,
  route: 'schedules' | 'triggers',
  field: 'fireIds' | 'startIds',
  fireIds: readonly string[],
  timeoutMs: number,
): Promise<ReadonlySet<string> | null> {
  try {
    const res = await fetch(
      `http://${handle.host}:${handle.port}/v1/${route}/worktrees/finished`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${handle.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ [field]: fireIds }),
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!res.ok) {
      return null;
    }
    const body: unknown = await res.json();
    if (typeof body !== 'object' || body === null) {
      return null;
    }
    const answered = (body as { finished?: unknown }).finished;
    if (!Array.isArray(answered)) {
      return null;
    }
    // Only ids that were ASKED about. A reply naming anything else is not an
    // answer to this question, and acting on it would collect a worktree
    // nobody asked about.
    const asked = new Set(fireIds);
    return new Set(
      answered.filter(
        (id): id is string => typeof id === 'string' && asked.has(id),
      ),
    );
  } catch {
    return null;
  }
}
