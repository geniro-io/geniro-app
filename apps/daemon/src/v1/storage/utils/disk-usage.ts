import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { SeenInodes } from '../storage.types';

const BLOCK_BYTES = 512;
const AT_ONCE = 64;

export function newSeenInodes(): SeenInodes {
  return new Set();
}

/** Runs `work` over every item, `AT_ONCE` at a time, keeping the input order. */
export async function mapBatched<T, R>(
  items: readonly T[],
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let from = 0; from < items.length; from += AT_ONCE) {
    out.push(
      ...(await Promise.all(items.slice(from, from + AT_ONCE).map(work))),
    );
  }
  return out;
}

/**
 * Space a file or directory tree takes on disk, in bytes: allocated blocks,
 * not apparent length, never following a symlink. A path that vanishes or
 * cannot be read mid-walk counts as nothing rather than failing the scan.
 * Each answer waits for a turn of the daemon's event loop, so files are asked
 * about a batch a turn: one by one would take a turn per file.
 */
export async function measurePath(
  path: string,
  seen: SeenInodes = newSeenInodes(),
): Promise<number> {
  let total = 0;
  const visit = async (current: string): Promise<string[]> => {
    const info = await lstat(current).catch(() => null);
    if (info === null) {
      return [];
    }
    const key = `${info.dev}:${info.ino}`;
    if (seen.has(key)) {
      return [];
    }
    seen.add(key);
    total += info.blocks * BLOCK_BYTES;
    if (!info.isDirectory()) {
      return [];
    }
    const names = await readdir(current).catch(() => [] as string[]);
    return names.map((name) => join(current, name));
  };
  let level = [path];
  while (level.length > 0) {
    level = (await mapBatched(level, visit)).flat();
  }
  return total;
}

/** The names directly inside a directory; empty when it does not exist. */
export async function listNames(dir: string): Promise<string[]> {
  return (await readdir(dir).catch(() => [] as string[])).sort();
}
