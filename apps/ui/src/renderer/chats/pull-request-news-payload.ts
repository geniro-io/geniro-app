/**
 * The rows of a pull request's news.
 *
 * TWIN PARSER: `HostRowWire.pullRequestWake` and `.pullRequestChecks`
 * (`PullRequestChecksRow`) in the daemon's `v1/agents/chat.types.ts`.
 */
export interface PullRequestNews {
  delivery: string;
  /** `#482` or `!482`. */
  label: string;
  url: string;
  failed: readonly string[];
  conflict: boolean;
  /** Every check finished and none failed. */
  passed: boolean;
  try: number;
  maxTries: number | null;
  /** What the agent was told, word for word. */
  text: string;
}

/** The message of a row that only opened a turn for the news (`pullRequestWakeRow` in the daemon). */
const WAKE_MESSAGE = 'Pull request checks';

function readNews(raw: unknown): PullRequestNews | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const row = raw as Record<string, unknown>;
  const { delivery, label, url, failed, conflict, maxTries, text } = row;
  const tried = row.try;
  if (
    typeof delivery !== 'string' ||
    typeof label !== 'string' ||
    typeof url !== 'string' ||
    !Array.isArray(failed) ||
    !failed.every((name) => typeof name === 'string') ||
    typeof conflict !== 'boolean' ||
    typeof tried !== 'number' ||
    (maxTries !== null && typeof maxTries !== 'number') ||
    typeof text !== 'string'
  ) {
    return null;
  }
  return {
    delivery,
    label,
    url,
    failed,
    conflict,
    passed: row.passed === true,
    try: tried,
    maxTries,
    text,
  };
}

/** The news a row recorded, or null for any other row. */
export function readPullRequestNews(
  payload: unknown,
): PullRequestNews[] | null {
  if (payload === null || typeof payload !== 'object') {
    return null;
  }
  const rows = (payload as { pullRequestChecks?: unknown }).pullRequestChecks;
  if (!Array.isArray(rows)) {
    return null;
  }
  const news = rows
    .map(readNews)
    .filter((entry): entry is PullRequestNews => entry !== null);
  return news.length === 0 ? null : news;
}

/**
 * What a row that opened a turn for the news still has to say: its message
 * without the wake's own, which wakes joined into one turn can add to. Null for
 * any other row.
 */
export function pullRequestWakeRest(payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object') {
    return null;
  }
  const row = payload as { pullRequestWake?: unknown; message?: unknown };
  if (row.pullRequestWake !== true || typeof row.message !== 'string') {
    return null;
  }
  return row.message.replace(WAKE_MESSAGE, '').trim();
}

/**
 * A pull request the user merged from geniro.
 *
 * TWIN PARSER: `HostRowWire.pullRequestMerged` (`PullRequestMergedRow`) in the
 * daemon's `v1/agents/chat.types.ts`.
 */
export interface PullRequestMergedNote {
  label: string;
  how: 'squashed' | 'merged' | 'rebased';
  base: string;
  skippedReview: boolean;
}

export function readPullRequestMerged(
  payload: unknown,
): PullRequestMergedNote | null {
  const merged =
    payload === null || typeof payload !== 'object'
      ? undefined
      : (payload as { pullRequestMerged?: unknown }).pullRequestMerged;
  if (merged === null || typeof merged !== 'object') {
    return null;
  }
  const { label, how, base, skippedReview } = merged as Record<string, unknown>;
  return typeof label === 'string' &&
    (how === 'squashed' || how === 'merged' || how === 'rebased') &&
    typeof base === 'string'
    ? { label, how, base, skippedReview: skippedReview === true }
    : null;
}
