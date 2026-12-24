import type { ToolSpan } from '../chat.types';
import { firstIndexWhere } from './first-index-where';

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

/** Rows of one run by the key they are looked up under, each list in seq order. */
function bySeqPerKey<Row extends { seq: number }>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
): Map<string, Row[]> {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const list = grouped.get(key);
    if (list === undefined) {
      grouped.set(key, [row]);
    } else {
      list.push(row);
    }
  }
  for (const list of grouped.values()) {
    list.sort((a, b) => a.seq - b.seq);
  }
  return grouped;
}

function firstAfter<Row extends { seq: number }>(
  rows: readonly Row[] | undefined,
  seq: number,
): Row | null {
  return (
    rows?.[firstIndexWhere(rows.length, (index) => rows[index]!.seq > seq)] ??
    null
  );
}

/**
 * Finds the member's next call of a failed call's tool in the same conversation
 * (in a team run, the same call; a CLI sub-agent's calls apart from its
 * member's), before that conversation's turn ended; null when there is none.
 * `spans` and `endings` are one run's, read up to its snapshot, and grouped
 * once: a long run fails hundreds of calls among tens of thousands.
 */
export function retryFinder(
  spans: readonly ToolSpan[],
  endings: readonly TurnEnding[],
): (failed: ToolSpan) => ToolSpan | null {
  const conversationOf = (row: Pick<TurnEnding, 'memberId' | 'inCall'>) =>
    JSON.stringify([row.memberId, row.inCall ?? '']);
  const callsOf = (span: ToolSpan) =>
    JSON.stringify([
      span.memberId,
      span.inCall ?? '',
      span.name,
      span.delegate,
    ]);
  const calls = bySeqPerKey(spans, callsOf);
  const ends = bySeqPerKey(endings, conversationOf);
  return (failed) => {
    const end = firstAfter(ends.get(conversationOf(failed)), failed.seq);
    const next = firstAfter(calls.get(callsOf(failed)), failed.seq);
    return next !== null && (end === null || next.seq < end.seq) ? next : null;
  };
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
