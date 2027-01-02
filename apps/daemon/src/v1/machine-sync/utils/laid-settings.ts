import { isDeepStrictEqual } from 'node:util';

import type {
  OwnSettings,
  SettingsChange,
  SettingValue,
} from '../../agents/adapters/own-files';
import type { LaidItem, LaidSettings, LaidValue } from './own-ledger';

export interface WantedSettings {
  mark: string;
  values: Record<string, SettingValue>;
  lists: Record<string, string[]>;
}

export function newLaidSettings(): LaidSettings {
  return { values: {}, lists: {}, marks: {}, held: {} };
}

/**
 * Brings the keys one Mac gives into the server's settings, one by one and
 * never over another Mac's. A key this Mac no longer gives goes back to what
 * stood there, while what stands there is still what was laid. Writing first
 * and forgetting after, so a failed write is tried again whole.
 */
export async function laySettings(
  laid: LaidSettings,
  settings: OwnSettings,
  home: string,
  wanted: WantedSettings,
  save: () => Promise<void>,
): Promise<void> {
  const current = await settings.current();
  const change: SettingsChange = { set: {}, add: {}, remove: {} };
  const held: string[] = [];
  /** Keys that could not be written, each with why. */
  let refused: Record<string, string> = {};
  const forget: (() => void)[] = [];
  const written: (LaidValue | LaidItem)[] = [];

  for (const key of new Set([
    ...Object.keys(laid.values),
    ...Object.keys(wanted.values),
  ])) {
    const record = laid.values[key];
    const value = wanted.values[key];
    const mine = record?.givers.includes(home) === true;
    if (value === undefined || !settings.allows(key, value)) {
      if (value !== undefined) {
        held.push(`${key} (not a setting this server takes)`);
      }
      if (mine) {
        leave(record, home, forget, () => {
          if (isDeepStrictEqual(current.values[key], record.laid)) {
            change.set[key] = record.prior;
          }
          forget.push(() => {
            if (!(key in refused)) {
              delete laid.values[key];
            }
          });
        });
      }
      continue;
    }
    if (record !== undefined && record.givers[0] !== home) {
      if (!isDeepStrictEqual(record.laid, value)) {
        held.push(`${key} (another Mac of yours set it)`);
      } else if (!mine) {
        record.givers.push(home);
      }
      continue;
    }
    // Unchanged on this Mac: what the server made of it stays.
    if (record?.written && isDeepStrictEqual(record.laid, value)) {
      continue;
    }
    const now = current.values[key];
    const prior =
      record !== undefined &&
      (!record.written || isDeepStrictEqual(now, record.laid))
        ? record.prior
        : (now ?? null);
    const next = { givers: [home], laid: value, prior, written: false };
    laid.values[key] = next;
    change.set[key] = value;
    written.push(next);
  }

  for (const key of new Set([
    ...Object.keys(laid.lists),
    ...Object.keys(wanted.lists),
  ])) {
    if (!settings.allowsList(key)) {
      continue;
    }
    const items = (laid.lists[key] ??= {});
    const now = new Set(current.lists[key]);
    const want = new Set(wanted.lists[key]);
    for (const [item, record] of Object.entries(items)) {
      if (!want.has(item) && record.givers.includes(home)) {
        leave(record, home, forget, () => {
          if (!record.had && now.has(item)) {
            (change.remove[key] ??= []).push(item);
          }
          forget.push(() => delete items[item]);
        });
      }
    }
    for (const item of want) {
      let record = items[item];
      if (record === undefined) {
        const had = now.has(item);
        record = items[item] = { givers: [home], had, written: had };
      } else if (!record.givers.includes(home)) {
        record.givers.push(home);
      }
      if (!record.written) {
        if (!now.has(item)) {
          (change.add[key] ??= []).push(item);
        }
        written.push(record);
      }
    }
  }

  const changes = [change.set, change.add, change.remove].some(
    (part) => Object.keys(part).length > 0,
  );
  if (changes) {
    if (laid.made === undefined) {
      laid.made = !(await settings.isThere());
    }
    await save();
    refused = await settings.write(change);
    for (const [key, why] of Object.entries(refused)) {
      if (key in wanted.values) {
        delete laid.values[key];
      }
      held.push(`${key} (${why})`);
    }
  }
  for (const record of written) {
    record.written = true;
  }
  for (const drop of forget) {
    drop();
  }
  if (laid.made === true && holdsNothing(laid)) {
    await settings.dropEmpty();
    delete laid.made;
  }
  // What one Mac let go of or changed, another may get now: each looks again.
  if (changes) {
    laid.marks = {};
  }
  laid.marks[home] = wanted.mark;
  laid.held[home] = held;
  await save();
}

function holdsNothing({ values, lists }: LaidSettings): boolean {
  return [values, ...Object.values(lists)].every(
    (kept) => Object.keys(kept).length === 0,
  );
}

/** `home` gives it no more: with nobody left, `last` says how it goes. */
function leave(
  record: { givers: string[] },
  home: string,
  forget: (() => void)[],
  last: () => void,
): void {
  if (record.givers.length === 1) {
    last();
    return;
  }
  forget.push(() => {
    record.givers = record.givers.filter((giver) => giver !== home);
  });
}
