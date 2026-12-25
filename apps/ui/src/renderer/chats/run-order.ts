import type { RunStatusKind } from './run-status';

/**
 * The order the chat sidebar draws its threads in.
 *
 * Two tiers, then the newest bump inside each:
 *
 * 1. **`needs-input`** — the turn is open and cannot advance until a human
 *    answers. It is the only state where the app is waiting on the USER, so it
 *    leads whatever else is going on.
 * 2. Everything else, running threads included.
 *
 * A thread is bumped when the user writes into it, a turn of its own ends, or
 * it asks (`RunDto.bumpedAt`, the daemon's reading of the transcript, so a
 * full re-read orders like the live updates). What an agent writes while it
 * works moves nothing, or two working threads swap places forever. A run with
 * no bump yet keeps its `lastActivityOf` time, and `createdAt` breaks ties so
 * two threads that never moved still have a stable order.
 *
 * **Nothing here may change when a thread is OPENED**: every input is a fact
 * the daemon states about every run identically, so clicking a row cannot move
 * it.
 *
 * **This deliberately overrides {@link previewSectionRuns}' "the caller's order
 * is preserved" note**: rows move under the cursor when a turn starts or ends.
 * The tier is bounded: being ASKED something is the only transition into it.
 */
/**
 * When a run last DID something, as a row's time says it: the daemon's
 * `lastActivityAt` (its newest transcript row), else the row's own
 * `updatedAt` for a run that has no transcript yet.
 *
 * Not `updatedAt` alone, because that is when the ROW was last written, and
 * bookkeeping wrote it — the pull-request capture pass runs over every run a
 * list returns. Only a transcript row's time cannot be moved by anything but
 * the conversation.
 */
export function lastActivityOf(run: {
  lastActivityAt: string | null;
  updatedAt: string;
}): string {
  return run.lastActivityAt ?? run.updatedAt;
}

/** Where a list draws a run among the others: its last bump, else its last activity. */
export function listPlaceOf(run: {
  bumpedAt?: string | null;
  lastActivityAt: string | null;
  updatedAt: string;
}): string {
  return run.bumpedAt ?? lastActivityOf(run);
}

export function sortRunsForSidebar<
  TRun extends {
    id: string;
    updatedAt: string;
    lastActivityAt: string | null;
    bumpedAt?: string | null;
    createdAt: string;
  },
>(
  runs: readonly TRun[],
  {
    statusOf,
  }: {
    /**
     * The badge reading for a run — the sidebar's own, never the daemon row.
     *
     * It must be the reading taken for a run the user is NOT looking at, even
     * for the one they are. The focused reading is derived from the loaded
     * transcript, which arrives a beat after the click, so a thread parked on a
     * question left the leading tier for the length of that fetch and came
     * back: a row jumping down and up again under the pointer that opened it.
     */
    statusOf: (run: TRun) => RunStatusKind;
  },
): TRun[] {
  return [...runs].sort((a, b) => {
    const tier = attentionTier(a, statusOf) - attentionTier(b, statusOf);
    if (tier !== 0) {
      return tier;
    }
    // ISO-8601 UTC strings from the daemon, so a lexical compare IS a
    // chronological one.
    const place = listPlaceOf(b).localeCompare(listPlaceOf(a));
    return place !== 0 ? place : b.createdAt.localeCompare(a.createdAt);
  });
}

/** 0 leads. See the tiers in {@link sortRunsForSidebar}. */
function attentionTier<TRun extends { id: string }>(
  run: TRun,
  statusOf: (run: TRun) => RunStatusKind,
): number {
  return statusOf(run) === 'needs-input' ? 0 : 1;
}
