import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import type { UpdateFailure } from '../shared/contracts';
import { isUpdateFailure } from '../shared/update-failure';

/** `<userData>/updates/last-attempt.json`. */
export const UPDATE_RECORD_FILE = 'last-attempt.json';

/**
 * What the quit that puts a release in place leaves for the next launch:
 * `applying` before the renames, then `applied` or `failed`.
 */
export interface UpdateRecord {
  status: 'applying' | 'applied' | 'failed';
  fromVersion: string;
  toVersion: string;
  at: string;
  failure: UpdateFailure | null;
}

export interface UpdateRecordStore {
  read: () => UpdateRecord | null;
  write: (record: UpdateRecord) => void;
  clear: () => void;
}

function isUpdateRecord(value: unknown): value is UpdateRecord {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { status, fromVersion, toVersion, at, failure } =
    value as Partial<UpdateRecord>;
  return (
    (status === 'applying' || status === 'applied' || status === 'failed') &&
    typeof fromVersion === 'string' &&
    typeof toVersion === 'string' &&
    typeof at === 'string' &&
    (failure === null || isUpdateFailure(failure))
  );
}

/** Synchronous, because the write that matters most runs on the way out of the process. */
export function updateRecordFile(path: () => string): UpdateRecordStore {
  return {
    read: () => {
      try {
        const value: unknown = JSON.parse(readFileSync(path(), 'utf8'));
        return isUpdateRecord(value) ? value : null;
      } catch {
        return null;
      }
    },
    write: (record) => {
      try {
        mkdirSync(dirname(path()), { recursive: true });
        writeFileSync(path(), JSON.stringify(record), { mode: 0o600 });
      } catch {
        // The update log still carries the outcome.
      }
    },
    clear: () => {
      rmSync(path(), { force: true });
    },
  };
}
