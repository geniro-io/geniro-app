import { lstat, mkdir, readFile, rmdir, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { atomicWrite } from '../../../utils/atomic-file';
import type { OwnRoot } from '../../agents/adapters/own-files';
import type { LaidFile, Ledger, OwnLedger } from './own-ledger';
import { fileMark, neverTravels } from './own-tree';

/** A place of this machine a Mac may lay a file at. */
export interface Spot {
  key: string;
  root: OwnRoot;
  path: string;
  full: string;
}

/** The place a key from the wire names, below a root of this machine's own; null for any other. */
export function spotOf(roots: readonly OwnRoot[], key: string): Spot | null {
  const slash = key.indexOf('/');
  const path = key.slice(slash + 1);
  const segments = path.split('/');
  if (
    slash < 1 ||
    segments.some(
      (name) =>
        name === '' || name === '.' || name === '..' || /[\\\0]/.test(name),
    ) ||
    neverTravels(path) !== null
  ) {
    return null;
  }
  for (const root of roots) {
    if (root.id !== key.slice(0, slash)) {
      continue;
    }
    for (const entry of root.entries) {
      const fits =
        entry.kind === 'file'
          ? path === entry.path
          : path.startsWith(`${entry.path}/`) &&
            !entry.vendor?.includes(segments[entry.path.split('/').length]!);
      if (fits) {
        return { key, root, path, full: join(root.dir, path) };
      }
    }
  }
  return null;
}

/** Whether a link stands anywhere below the root on the way: nothing is read or written through one. */
export async function isThroughLink({ root, path }: Spot): Promise<boolean> {
  let at = root.dir;
  for (const segment of path.split('/')) {
    at = join(at, segment);
    const info = await lstatIfThere(at);
    if (info === null) {
      return false;
    }
    if (info.isSymbolicLink()) {
      return true;
    }
  }
  return false;
}

/** No file: a folder, a socket, a link. */
class SomethingElseThere extends Error {}

/** What stands there, or null. */
export async function fileThere(
  spot: Spot,
): Promise<{ data: Buffer; mode: number; mark: string } | null> {
  const info = await lstatIfThere(spot.full);
  if (info === null) {
    return null;
  }
  if (!info.isFile()) {
    throw new SomethingElseThere('something else stands there');
  }
  const data = await readFile(spot.full);
  const mode = info.mode & 0o7777;
  return { data, mode, mark: fileMark(data, (mode & 0o111) !== 0) };
}

export interface Laying {
  ledger: OwnLedger;
  doc: Ledger;
}

/**
 * Lays one file of a Mac. The path belongs to the Mac that laid it first:
 * another one with the same text shares it, with a different text changes
 * nothing. What stood there of the server's own is put aside first.
 */
export async function layFile(
  { ledger, doc }: Laying,
  spot: Spot,
  home: string,
  data: Buffer,
  exec: boolean,
): Promise<void> {
  if (await isThroughLink(spot)) {
    throw new Error('a link stands there');
  }
  const mark = fileMark(data, exec);
  const record = doc.files[spot.key];
  if (record !== undefined && record.givers[0] !== home) {
    if (record.laid === mark && !record.givers.includes(home)) {
      record.givers.push(home);
      await ledger.save(doc);
    }
    return;
  }
  const there = await fileThere(spot);
  if (there?.mark === mark) {
    doc.files[spot.key] = {
      givers: record?.laid === mark ? record.givers : [home],
      laid: mark,
      adopted: record === undefined ? true : record.adopted,
      aside: record?.aside ?? [],
    };
    await ledger.save(doc);
    return;
  }
  const next: LaidFile = {
    givers: [home],
    laid: record?.laid ?? null,
    pending: mark,
    aside: [...(record?.aside ?? [])],
  };
  if (there !== null && (there.mark !== record?.laid || record.adopted)) {
    next.aside.push({
      name: await ledger.putAside(there.data),
      mode: there.mode,
    });
  }
  doc.files[spot.key] = next;
  await makeFolders(doc, dirname(spot.full));
  await ledger.save(doc);
  // For the user the agents work as and nobody else on that machine.
  await write(spot.full, data, exec ? 0o700 : 0o600);
  next.laid = mark;
  delete next.pending;
  await ledger.save(doc);
}

/**
 * That Mac wants the file no more. Once no Mac does, it goes, and the server's
 * own comes back: only while what stands there is what was laid. It is written
 * down as gone only after that, so a failure is tried again whole.
 */
export async function releaseFile(
  { ledger, doc }: Laying,
  roots: readonly OwnRoot[],
  key: string,
  home: string,
): Promise<void> {
  const record = doc.files[key];
  if (!record?.givers.includes(home)) {
    return;
  }
  const others = record.givers.filter((giver) => giver !== home);
  if (others.length > 0) {
    record.givers = others;
    await ledger.save(doc);
    return;
  }
  const spot = spotOf(roots, key);
  const restore =
    spot === null || record.adopted || (await isThroughLink(spot))
      ? null
      : await fileThere(spot).catch((error: unknown) => {
          if (error instanceof SomethingElseThere) {
            return null;
          }
          throw error;
        });
  let restored: string | null = null;
  if (spot !== null && restore !== null && restore.mark === record.laid) {
    const own = record.aside.at(-1);
    if (own === undefined) {
      await unlink(spot.full);
      await dropEmptyFolders(doc, dirname(spot.full));
    } else {
      await write(spot.full, await ledger.aside(own.name), own.mode);
      restored = own.name;
    }
  }
  delete doc.files[key];
  await ledger.save(doc);
  if (restored !== null) {
    await ledger.dropAside(restored);
  }
}

/** Settles the writes a crash cut off: a file is claimed only once it stands there. */
export async function recover(
  { ledger, doc }: Laying,
  roots: readonly OwnRoot[],
): Promise<void> {
  const unsettled = Object.entries(doc.files).filter(
    ([, record]) => record.pending !== undefined,
  );
  if (unsettled.length === 0) {
    return;
  }
  const unused: string[] = [];
  for (const [key, record] of unsettled) {
    const spot = spotOf(roots, key);
    const there =
      spot === null ? null : await fileThere(spot).catch(() => null);
    if (there?.mark === record.pending) {
      record.laid = there!.mark;
    } else if (record.laid === null) {
      delete doc.files[key];
      unused.push(...record.aside.map(({ name }) => name));
    }
    delete record.pending;
  }
  await ledger.save(doc);
  await Promise.all(unused.map((name) => ledger.dropAside(name)));
}

function write(path: string, data: Buffer, mode: number): Promise<void> {
  return atomicWrite(path, data, { mode });
}

async function makeFolders(doc: Ledger, folder: string): Promise<void> {
  const missing: string[] = [];
  for (let at = folder; (await lstatIfThere(at)) === null; at = dirname(at)) {
    missing.unshift(at);
  }
  for (const made of missing) {
    await mkdir(made);
    doc.folders.push(made);
  }
}

async function dropEmptyFolders(doc: Ledger, folder: string): Promise<void> {
  for (let at = folder; doc.folders.includes(at); at = dirname(at)) {
    try {
      await rmdir(at);
    } catch {
      return;
    }
    doc.folders = doc.folders.filter((made) => made !== at);
  }
}

async function lstatIfThere(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return null;
    }
    throw error;
  }
}
