import { createContext, useContext } from 'react';

import {
  readRunRecords,
  withRunRecord,
  writeRunRecords,
} from '../command-center/run-records';
import type { ReadingPlace } from './review-reading-place';

/** A comment field opened on a file; `quote` is what the picked lines said. */
export type ReviewTarget =
  | { kind: 'file' }
  | {
      kind: 'lines';
      side: 'new' | 'old';
      start: number;
      end: number;
      quote: string;
      /** The lines next to the picked ones then, nearest first. */
      above: string[];
      below: string[];
      /** The hash of the diff they were picked in: while it holds, so do the numbers. */
      diff: number;
    };

/** What closing the review screen would otherwise lose, per thread. */
export interface ReviewMemory {
  /** The key of the file being read. */
  current: string | null;
  place: ReadingPlace | null;
  /** The comment fields open on each file; one alone is how an older version kept it. */
  targets: Record<string, ReviewTarget | ReviewTarget[]>;
  /** The comments whose edit field is open. */
  editing: Record<string, boolean>;
  /** The words typed and not added yet, by field. */
  texts: Record<string, string>;
  /** The note typed for the whole review; absent when a thread has none. */
  note?: string;
  /** A review sent and still waiting for its turn to end. */
  pending?: StoredReview;
}

export interface StoredReview {
  clientMessageId: string;
  note: string | null;
  outdated: string[];
  isTeam: boolean;
}

interface Entries {
  targets: ReviewTarget | ReviewTarget[];
  editing: boolean;
  texts: string;
}

const KEY = 'geniro.reviewMemory';
const THREADS_KEPT = 30;

const EMPTY: ReviewMemory = {
  current: null,
  place: null,
  targets: {},
  editing: {},
  texts: {},
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isMemory = (value: unknown): value is ReviewMemory =>
  isObject(value) &&
  (value.current === null || typeof value.current === 'string') &&
  isObject(value.targets) &&
  isObject(value.editing) &&
  isObject(value.texts);

/** The threads with a review still waiting, as this device remembers them. */
export function runsWithPendingReview(): string[] {
  return Object.entries(readRunRecords(KEY, isMemory))
    .filter(([, memory]) => memory.pending !== undefined)
    .map(([runId]) => runId);
}

export function readReviewMemory(runId: string): ReviewMemory {
  return readRunRecords(KEY, isMemory)[runId] ?? EMPTY;
}

export function writeReviewMemory(
  runId: string,
  change: (was: ReviewMemory) => ReviewMemory,
): void {
  const records = readRunRecords(KEY, isMemory);
  writeRunRecords(
    KEY,
    withRunRecord(
      records,
      runId,
      change(records[runId] ?? EMPTY),
      THREADS_KEPT,
    ),
  );
}

export function forgetReviewMemory(runId: string): void {
  const { [runId]: dropped, ...rest } = readRunRecords(KEY, isMemory);
  if (dropped !== undefined) {
    writeRunRecords(KEY, rest);
  }
}

/** The thread whose review is on screen; null keeps nothing. */
export const ReviewThreadContext = createContext<string | null>(null);

/** Reads and writes one kind of field the open review remembers. */
export function useReviewEntries<F extends keyof Entries>(
  field: F,
): {
  read: (key: string) => Entries[F] | null;
  write: (key: string, value: Entries[F] | null) => void;
} {
  const runId = useContext(ReviewThreadContext);
  return {
    read: (key) =>
      runId === null
        ? null
        : ((readReviewMemory(runId)[field][key] as Entries[F] | undefined) ??
          null),
    write: (key, value) => {
      if (runId === null) {
        return;
      }
      writeReviewMemory(runId, (was) => {
        const entries: Record<string, unknown> = { ...was[field] };
        delete entries[key];
        if (value !== null) {
          entries[key] = value;
        }
        return { ...was, [field]: entries };
      });
    },
  };
}
