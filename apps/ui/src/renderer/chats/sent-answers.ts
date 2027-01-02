import { useSyncExternalStore } from 'react';

import {
  readRunRecords,
  withRunRecord,
  writeRunRecords,
} from '../command-center/run-records';
import { useLatestCallback } from '../components/use-latest-callback';

const SENT_KEY = 'geniro.sentAnswers';
const SENT_KEPT = 200;

const listeners = new Set<() => void>();

const isText = (value: unknown): value is string => typeof value === 'string';

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The words this device sent as a message in answer to a closed request of
 * thread `runId`, or null while it sent none.
 */
export function useSentAnswer(
  runId: string | null,
  requestId: string | null,
): [string | null, (words: string) => void] {
  const id =
    runId === null || requestId === null ? null : `${runId}:${requestId}`;
  const words = useSyncExternalStore(subscribe, () =>
    id === null ? null : (readRunRecords(SENT_KEY, isText)[id] ?? null),
  );
  const note = useLatestCallback(
    (sent: string) => {
      if (id === null) {
        return;
      }
      writeRunRecords(
        SENT_KEY,
        withRunRecord(readRunRecords(SENT_KEY, isText), id, sent, SENT_KEPT),
      );
      listeners.forEach((listener) => listener());
    },
    [id],
  );
  return [words, note];
}

/** Drop every sent answer of a thread that no longer exists. */
export function forgetSentAnswers(runId: string): void {
  const records = Object.entries(readRunRecords(SENT_KEY, isText));
  const kept = records.filter(([id]) => !id.startsWith(`${runId}:`));
  if (kept.length < records.length) {
    writeRunRecords(SENT_KEY, Object.fromEntries(kept));
  }
}
