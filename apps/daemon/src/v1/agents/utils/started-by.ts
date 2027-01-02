import { asRecord } from './json-util';

/** The access key a run was started with, and what tells a repeated request from another one under the same number. */
export interface StartedBy {
  keyId: string;
  keyName: string;
  /** SHA-256 of the first request's body. */
  digest: string;
}

export function readStartedBy(stored: string | null): StartedBy | null {
  if (stored === null) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    return null;
  }
  const record = asRecord(parsed);
  return typeof record?.keyId === 'string' &&
    typeof record.keyName === 'string' &&
    typeof record.digest === 'string'
    ? {
        keyId: record.keyId,
        keyName: record.keyName,
        digest: record.digest,
      }
    : null;
}

export function startedWithField(stored: string | null): {
  startedWith?: string;
} {
  const by = readStartedBy(stored);
  return by === null ? {} : { startedWith: by.keyName };
}
