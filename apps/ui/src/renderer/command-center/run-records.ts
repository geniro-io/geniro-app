/** What this device remembers about each thread under one localStorage key, by run id. */
export type RunRecords<T> = Readonly<Record<string, T>>;

/** The records under `key` that pass `isRecord`; empty when none or unreadable. */
export function readRunRecords<T>(
  key: string,
  isRecord: (value: unknown) => value is T,
): RunRecords<T> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (typeof stored !== 'object' || stored === null) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(stored).filter(([, value]) => isRecord(value)),
    );
  } catch {
    return {};
  }
}

/** False when the browser would not keep it. */
export function writeRunRecords<T>(
  key: string,
  records: RunRecords<T>,
): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

/** `records` with `runId` set last, the oldest dropped past `cap`. */
export function withRunRecord<T>(
  records: RunRecords<T>,
  runId: string,
  value: T,
  cap: number,
): RunRecords<T> {
  const entries = Object.entries(records).filter(([id]) => id !== runId);
  entries.push([runId, value]);
  return Object.fromEntries(entries.slice(-cap));
}
