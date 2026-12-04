import type { DaemonHandle } from '../shared/contracts';

/** How long the daemon may take to answer before the question is dropped. */
const FETCH_TIMEOUT_MS = 10_000;

/**
 * Which of these scheduled fires' work is finished, asked of the daemon — or
 * null when it could not answer, which every caller reads as "collect nothing".
 *
 * TWIN PARSER: the reply of `POST /v1/schedules/worktrees/finished` in
 * `apps/daemon/src/v1/schedules/`. This process imports no daemon source, so
 * the reply is read defensively rather than typed, as `finished-tasks.ts` does.
 */
export async function readFinishedScheduleFires(
  handle: DaemonHandle,
  fireIds: readonly string[],
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<ReadonlySet<string> | null> {
  try {
    const res = await fetch(
      `http://${handle.host}:${handle.port}/v1/schedules/worktrees/finished`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${handle.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ fireIds }),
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
