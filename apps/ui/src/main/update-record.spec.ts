import {
  existsSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { UpdateFailure } from '../shared/contracts';
import {
  UPDATE_RECORD_FILE,
  type UpdateRecord,
  updateRecordFile,
} from './update-record';

const FAILURE: UpdateFailure = {
  step: 'apply',
  reason: 'no-permission',
  error: "EPERM: operation not permitted, rename '/Applications/Geniro.app'",
  code: 'EPERM',
  path: '/Applications/Geniro.app',
  at: '2026-12-04T10:00:00.000Z',
  fromVersion: '1.3.0',
  toVersion: '1.4.0',
  neededBytes: null,
  freeBytes: null,
};

const APPLIED: UpdateRecord = {
  status: 'applied',
  fromVersion: '1.3.0',
  toVersion: '1.4.0',
  at: '2026-12-04T10:00:00.000Z',
  failure: null,
};

let dir: string;
let recordPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'update-record-'));
  recordPath = join(dir, UPDATE_RECORD_FILE);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('updateRecordFile', () => {
  it('reads back the record it wrote', () => {
    const store = updateRecordFile(() => recordPath);

    store.write(APPLIED);

    expect(store.read()).toEqual(APPLIED);
  });

  it('reads back a failed record with its whole failure', () => {
    const store = updateRecordFile(() => recordPath);
    const failed: UpdateRecord = {
      ...APPLIED,
      status: 'failed',
      failure: FAILURE,
    };

    store.write(failed);

    expect(store.read()).toEqual(failed);
  });

  it('reads nothing when no record was ever written', () => {
    expect(updateRecordFile(() => recordPath).read()).toBeNull();
  });

  it('reads nothing from a file that is not JSON', () => {
    writeFileSync(recordPath, '{"status": ');

    expect(updateRecordFile(() => recordPath).read()).toBeNull();
  });

  it('reads nothing from a record with an unknown status', () => {
    writeFileSync(
      recordPath,
      JSON.stringify({ ...APPLIED, status: 'pending' }),
    );

    expect(updateRecordFile(() => recordPath).read()).toBeNull();
  });

  it('reads nothing from a failed record whose failure is malformed', () => {
    writeFileSync(
      recordPath,
      JSON.stringify({
        ...APPLIED,
        status: 'failed',
        failure: { ...FAILURE, reason: 'bogus' },
      }),
    );

    expect(updateRecordFile(() => recordPath).read()).toBeNull();
  });

  it('clears the record, and clearing again does not throw', () => {
    const store = updateRecordFile(() => recordPath);
    store.write(APPLIED);

    store.clear();

    expect(store.read()).toBeNull();
    expect(() => store.clear()).not.toThrow();
  });

  it('keeps the record readable by its owner only', () => {
    updateRecordFile(() => recordPath).write(APPLIED);

    expect(statSync(recordPath).mode & 0o777).toBe(0o600);
  });

  it('creates the folder it is written into', () => {
    const nested = join(dir, 'updates', UPDATE_RECORD_FILE);
    const store = updateRecordFile(() => nested);

    store.write(APPLIED);

    expect(existsSync(nested)).toBe(true);
    expect(store.read()).toEqual(APPLIED);
  });
});
