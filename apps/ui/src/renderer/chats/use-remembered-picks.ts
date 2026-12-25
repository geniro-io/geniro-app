import { useRef, useState } from 'react';

import {
  REMEMBERED_PICK_KEYS,
  type RememberedPickKey,
  type Settings,
} from '../../shared/contracts';
import { useLatestCallback } from '../components/use-latest-callback';
import { reportRendererIssue } from '../debug/report-ui-errors';
import { rewriteSetting } from '../rewrite-setting';

type RememberedPicks = Pick<Settings, RememberedPickKey>;

const NO_PICKS: RememberedPicks = {
  configDirs: {},
  recentConfigDirs: {},
  lastModels: {},
  lastEfforts: {},
  lastContextWindows: {},
  lastModelParameters: {},
};

/** `record` with `key` at `value`, or without it for null; the same record when that changes nothing. */
export function withEntry<T extends object, K extends keyof T>(
  record: T,
  key: K,
  value: NonNullable<T[K]> | null,
): T {
  if (value === null ? !(key in record) : record[key] === value) {
    return record;
  }
  const next = { ...record };
  if (value === null) {
    delete next[key];
  } else {
    next[key] = value;
  }
  return next;
}

/**
 * What the new chat remembers per CLI. An edit goes to the screen and to
 * settings.json as a change of what each holds, so clearing an entry survives a
 * read that began before it as well as setting one does.
 */
export function useRememberedPicks(): {
  picks: RememberedPicks;
  edit: <K extends RememberedPickKey>(
    key: K,
    change: (current: Settings[K]) => Settings[K],
  ) => void;
  /** Called as a read of settings.json starts; what it returns takes the answer. */
  startRead: () => (
    stored: Partial<Settings>,
    keys?: readonly RememberedPickKey[],
  ) => void;
} {
  const [picks, setPicks] = useState(NO_PICKS);
  const edits = useRef<((held: RememberedPicks) => RememberedPicks)[]>([]);
  const settled = useRef(0);

  const edit = useLatestCallback(
    <K extends RememberedPickKey>(
      key: K,
      change: (current: Settings[K]) => Settings[K],
    ): void => {
      const apply = (held: RememberedPicks): RememberedPicks =>
        withEntry(held, key, change(held[key] as Settings[K]));
      edits.current.push(apply);
      setPicks(apply);
      void rewriteSetting(key, change)
        .catch((err: unknown) =>
          reportRendererIssue(`could not remember ${key}`, {
            error: String(err),
          }),
        )
        .finally(() => {
          settled.current += 1;
        });
    },
    [],
  );

  const startRead = useLatestCallback(() => {
    const from = settled.current;
    return (
      stored: Partial<Settings>,
      keys: readonly RememberedPickKey[] = REMEMBERED_PICK_KEYS,
    ): void => {
      const missed = edits.current.slice(from);
      setPicks((held) =>
        missed.reduce((next, apply) => apply(next), {
          ...held,
          ...Object.fromEntries(keys.map((key) => [key, stored[key] ?? {}])),
        }),
      );
    };
  }, []);

  return { picks, edit, startRead };
}
