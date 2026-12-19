import type { EntityManager } from '@mikro-orm/sqlite';

import type { ItemDao } from '../dao/item.dao';
import { type ScriptFailure, scriptFailureOf } from './failure-incidents';
import { asRecord, asString } from './json-util';
import { toolResultText } from './payload-field-text';

/** How many failed calls' result rows one statement reads. */
const FAILURE_ROWS_READ = 200;

/** How much of a failed call's error is kept to sign it; a signature reads its first line. */
const FAILURE_TEXT_READ_CHARS = 4_000;

/** A failed call as its result row says it. */
export interface FailedCallReading {
  /** What it answered, cut to what a signature needs. */
  error: string;
  /** The call's id; null when the row names none. */
  callId: string | null;
  /** The `execute` call a script made it in. */
  parentCallId: string | null;
  /** What an `execute` answer ended in, read before the cut, its message cut like `error`. */
  scriptFailure: ScriptFailure | null;
}

function idsOf(payload: string): {
  callId: string | null;
  parentCallId: string | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return { callId: null, parentCallId: null };
  }
  const record = asRecord(parsed);
  return {
    callId: asString(record?.id),
    parentCallId: asString(record?.parentCallId),
  };
}

/**
 * Each failed call of one run whose result row is at one of `resultSeqs`, at
 * or below `maxSeq`, read in windows of one statement each: its error cut to
 * what a signature needs, its ids, and the error an `execute` answer ended in;
 * a row not found has no entry.
 */
export async function failedCallReadings(
  itemDao: Pick<ItemDao, 'rowsAtSeqs'>,
  runId: string,
  resultSeqs: readonly number[],
  maxSeq: number,
  em: EntityManager,
  yieldTurn: () => Promise<void>,
): Promise<Map<number, FailedCallReading>> {
  const readings = new Map<number, FailedCallReading>();
  for (let at = 0; at < resultSeqs.length; at += FAILURE_ROWS_READ) {
    const rows = await itemDao.rowsAtSeqs(
      runId,
      resultSeqs.slice(at, at + FAILURE_ROWS_READ),
      maxSeq,
      em,
    );
    for (const row of rows) {
      const text = toolResultText(row.payload);
      const failure = scriptFailureOf(text);
      readings.set(row.seq, {
        error: text.slice(0, FAILURE_TEXT_READ_CHARS),
        ...idsOf(row.payload),
        scriptFailure:
          failure === null
            ? null
            : {
                kind: failure.kind,
                message: failure.message.slice(0, FAILURE_TEXT_READ_CHARS),
              },
      });
    }
    await yieldTurn();
  }
  return readings;
}

/**
 * The error text of each failed call of one run whose result row is at one
 * of `resultSeqs`, at or below `maxSeq`, read in windows of one statement
 * each and cut to what a signature needs; a row not found has no entry.
 */
export async function failedCallErrors(
  itemDao: Pick<ItemDao, 'rowsAtSeqs'>,
  runId: string,
  resultSeqs: readonly number[],
  maxSeq: number,
  em: EntityManager,
  yieldTurn: () => Promise<void>,
): Promise<Map<number, string>> {
  const readings = await failedCallReadings(
    itemDao,
    runId,
    resultSeqs,
    maxSeq,
    em,
    yieldTurn,
  );
  return new Map([...readings].map(([seq, reading]) => [seq, reading.error]));
}
