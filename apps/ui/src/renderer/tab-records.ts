import { randomId } from './random-id';

const TAB_KEY = 'geniro.tabName';

/**
 * This tab's name in record keys. It lies in session storage only from the
 * page's going to its return, since a duplicated tab starts with a copy of what
 * lies there.
 */
function takeTabName(): string {
  let name = randomId();
  try {
    name = sessionStorage.getItem(TAB_KEY) ?? name;
    sessionStorage.removeItem(TAB_KEY);
  } catch {
    return name;
  }
  window.addEventListener('pagehide', () => {
    try {
      sessionStorage.setItem(TAB_KEY, name);
    } catch {
      return;
    }
  });
  return name;
}

const tab = takeTabName();

/** A record is written by its own tab alone, so two tabs never overwrite each other's. */
export const ownRecordKey = (prefix: string, runId: string): string =>
  `${prefix}${runId}:${tab}`;

export interface TabRecord {
  key: string;
  runId: string;
  own: boolean;
  raw: string | null;
}

/** Every tab's records under `prefix`: of one thread, or of all. */
export function tabRecordsOnDevice(
  prefix: string,
  runId?: string,
): TabRecord[] {
  try {
    return Object.keys(localStorage).flatMap((key) => {
      if (!key.startsWith(prefix)) {
        return [];
      }
      const of = key.slice(prefix.length, key.lastIndexOf(':'));
      return runId !== undefined && of !== runId
        ? []
        : [
            {
              key,
              runId: of,
              own: key === ownRecordKey(prefix, of),
              raw: localStorage.getItem(key),
            },
          ];
    });
  } catch {
    return [];
  }
}

export function dropTabRecord(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    return;
  }
}
