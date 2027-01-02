import { asRecord } from '../../agents/utils/json-util';

export interface ManagerAnnounced {
  runIds: Set<string>;
  itemIds: Set<string>;
  /** The finish key the newest row of each thread announces; a run whose newest row names none is absent. */
  finishKeys: Map<string, string>;
  /** When the newest row of each thread was written. */
  rowAt: Map<string, string>;
  /** When each thread's newest finish, a failure aside, was told. */
  finishedAt: Map<string, string>;
  /** The answers to the user's own messages told, by {@link replyShownKey}. */
  replies: Set<string>;
}

export function replyShownKey(runId: string, answerSeq: number): string {
  return `${runId}:${answerSeq}`;
}

/** One of a manager's host rows: what it carries, and when it was written. */
export interface AnnouncingRow {
  payload: unknown;
  at: string;
}

/** The threads and waiting items a manager's host rows already announce. */
export function announcedIn(rows: readonly AnnouncingRow[]): ManagerAnnounced {
  const runIds = new Set<string>();
  const itemIds = new Set<string>();
  const finishKeys = new Map<string, string>();
  const rowAt = new Map<string, string>();
  const finishedAt = new Map<string, string>();
  const replies = new Set<string>();
  for (const { payload, at } of rows) {
    const record = asRecord(payload);
    const done = record?.threadDone;
    if (Array.isArray(done)) {
      for (const entry of done) {
        const runId = asRecord(entry)?.runId;
        const finishKey = asRecord(entry)?.finishKey;
        if (typeof runId === 'string') {
          runIds.add(runId);
          rowAt.set(runId, at);
          if (asRecord(entry)?.failed !== true) {
            finishedAt.set(runId, at);
          }
          if (typeof finishKey === 'string') {
            finishKeys.set(runId, finishKey);
          } else {
            finishKeys.delete(runId);
          }
        }
      }
    }
    const replied = asRecord(record?.threadReplied);
    if (
      typeof replied?.runId === 'string' &&
      typeof replied.answerSeq === 'number'
    ) {
      replies.add(replyShownKey(replied.runId, replied.answerSeq));
    }
    const items = asRecord(record?.waitingItems)?.items;
    if (Array.isArray(items)) {
      for (const entry of items) {
        const id = asRecord(entry)?.id;
        if (typeof id === 'string') {
          itemIds.add(id);
        }
      }
    }
  }
  return { runIds, itemIds, finishKeys, rowAt, finishedAt, replies };
}
