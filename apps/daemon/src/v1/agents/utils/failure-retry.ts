import type { ToolSpan } from '../chat.types';

/** At most this many key names in a retry's `dropped` or `added`. */
export const RETRY_KEYS_LISTED = 20;

/** A key name in a retry is cut to this. */
export const RETRY_KEY_CHARS = 60;

/** The member's next call of a failed call's tool, and the input keys it changed. */
export interface FailureRetry {
  seq: number;
  failed: boolean;
  dropped: string[];
  added: string[];
}

/** A row that ends a turn, as `ItemDao.turnEndingsAfter` reads it. */
export interface TurnEnding {
  seq: number;
  memberId: string | null;
  inCall: string | null;
}

/**
 * The member's next call of `failed`'s tool in the same conversation (in a
 * team run, the same call; a CLI sub-agent's calls apart from its member's),
 * before that conversation's turn ended; null when there is none. `spans` and
 * `endings` are one run's, read up to its snapshot.
 */
export function retrySpanOf(
  failed: ToolSpan,
  spans: readonly ToolSpan[],
  endings: readonly TurnEnding[],
): ToolSpan | null {
  const sameConversation = (row: {
    memberId: string | null;
    inCall: string | null;
  }): boolean =>
    row.memberId === failed.memberId &&
    (row.inCall ?? '') === (failed.inCall ?? '');
  const end = endings
    .filter((ending) => ending.seq > failed.seq && sameConversation(ending))
    .reduce<number | null>(
      (first, ending) =>
        first === null ? ending.seq : Math.min(first, ending.seq),
      null,
    );
  return (
    spans
      .filter(
        (span) =>
          span.seq > failed.seq &&
          (end === null || span.seq < end) &&
          span.name === failed.name &&
          span.delegate === failed.delegate &&
          sameConversation(span),
      )
      .sort((a, b) => a.seq - b.seq)[0] ?? null
  );
}

/** The top-level keys of a `tool_call` row's input, never its values; none when the input is not an object. */
export function inputKeysOf(payload: unknown): string[] {
  const row = parsed(payload);
  if (!isRecord(row)) {
    return [];
  }
  const input = parsed(row.input);
  return isRecord(input) ? Object.keys(input) : [];
}

/** The keys the retry left out of the failed call's input, and the keys it sent anew. */
export function retryKeyChange(
  failedKeys: readonly string[],
  retryKeys: readonly string[],
): Pick<FailureRetry, 'dropped' | 'added'> {
  const listed = (keys: readonly string[], without: readonly string[]) =>
    keys
      .filter((key) => !without.includes(key))
      .slice(0, RETRY_KEYS_LISTED)
      .map((key) => key.slice(0, RETRY_KEY_CHARS));
  return {
    dropped: listed(failedKeys, retryKeys),
    added: listed(retryKeys, failedKeys),
  };
}

function parsed(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
