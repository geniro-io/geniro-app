import { type BigIntStats, constants, lstatSync } from 'node:fs';
import {
  chmod,
  copyFile,
  link,
  lstat,
  mkdir,
  readdir,
  readlink,
  rename,
  rm,
  rmdir,
  symlink,
} from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import { runGit } from './code-git';
import { folderConfig, inFolder, snapshotOf } from './code-snapshot';
import type { CodeFolder, CodeStore } from './code-store';
import {
  type Change,
  changesOf,
  entriesOf,
  treeWith,
  type Unit,
} from './folder-changes';

export interface WriteDeps {
  aside: Aside;
  /** Throws once the folder is not the one this is for any more. */
  confirm: () => void;
  /** Everything is at hand and nothing is written yet: what is about to happen is noted down here. */
  before: () => Promise<void>;
}

/** Names in the folder's top that a writing uses. */
export interface Aside {
  /** For what is on its way; gone when this is done. */
  side: string;
  /** For the originals nobody could put back: Geniro never deletes it. */
  kept: string;
  /** A folder of Geniro's own for the originals something took the place of: a program may have one open and write to it yet. */
  away: string;
}

export interface Written {
  /** The units that stand in the folder whole. */
  made: Unit[];
  /** Units that stand there in part: somebody was quicker while they were taken back. */
  stuck: Unit[];
  /** The folder with the originals of the stuck ones; null when each is back in its place. */
  originals: string | null;
}

const NOTHING_WRITTEN: Written = { made: [], stuck: [], originals: null };
/** The originals set aside, under their own paths, so they find their way back after any end of this. */
const OLD = 'old';

/**
 * Makes the changes in the folder, each unit whole or not at all, and answers
 * with those it made. A file is touched only while it is what `tree` says; one
 * the user or an editor is quicker with stays theirs. A new file never takes
 * the place of anything. An error means that nothing was written.
 */
export async function writeUnits(
  target: CodeFolder,
  store: CodeStore,
  tree: string,
  units: readonly Unit[],
  { aside, confirm, before }: WriteDeps,
): Promise<Written> {
  if (units.length === 0) {
    return NOTHING_WRITTEN;
  }
  const changes = units.flat();
  const staged = await stage(target, store, tree, changes);
  const seen = new Map(
    units.flatMap((unit) =>
      unit.map(({ path }) => [path, stampOf(target.root, path, unit)] as const),
    ),
  );
  const now = (await snapshotOf(target, store)).tree;
  const moved = new Set(
    (await changesOf(store, tree, now)).map(({ path }) => path),
  );
  const isStill = (unit: Unit): boolean =>
    unit.every(
      ({ path, was }) =>
        !moved.has(path) &&
        stampOf(target.root, path, unit) === seen.get(path) &&
        (was === null) === (seen.get(path) === null),
    );
  const seenFile = (path: string): string =>
    seen.get(path)?.split(',').slice(0, -1).join() ?? '';
  const isAsSeen = (path: string, at: string): boolean =>
    holds(() => {
      const found = lookAt(at);
      return found !== undefined && fileOf(found) === seenFile(path);
    });
  const ready = units.filter(isStill);
  if (ready.length === 0) {
    return NOTHING_WRITTEN;
  }
  confirm();
  await before();
  const dir = join(target.root, aside.side);
  const brought = new Map<string, string>();
  try {
    await mkdir(join(dir, OLD), { recursive: true, mode: 0o700 });
    for (const { path, becomes } of ready.flat()) {
      if (becomes !== null) {
        const file = join(dir, `new-${brought.size}`);
        await copyAs(join(staged, path), file, join(target.root, path));
        brought.set(path, file);
      }
    }
  } catch (error) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
  const made: Unit[] = [];
  const stuck: Unit[] = [];
  for (const unit of ready) {
    if (holds(() => isStill(unit)) && holds(confirm)) {
      const outcome = await make(target.root, dir, unit, brought, isAsSeen);
      if (outcome !== 'left') {
        (outcome === 'made' ? made : stuck).push(unit);
      }
    }
  }
  let here: string | null = null;
  for (const { path, was } of made.flat()) {
    const old = join(dir, OLD, path);
    if (was !== null && isAsSeen(path, old)) {
      await moveNew(old, join(aside.away, seenFile(path), path)).catch(
        // The folder is on another volume, where only a copy could go.
        async () => {
          here = join(target.root, aside.kept);
          await keepIn(here, path, old).catch(() => undefined);
        },
      );
    }
  }
  const originals = await putBackAside(target.root, aside).catch(() => dir);
  await rm(staged, { recursive: true, force: true }).catch(() => undefined);
  return { made, stuck, originals: originals ?? here };
}

/**
 * The originals put away that were written to since then come back into the
 * user's folder, beside what took their place. Answers with where they are.
 */
export async function bringWrittenBack(
  root: string,
  { away, kept }: Aside,
): Promise<string | null> {
  let originals: string | null = null;
  for (const { file, path: named } of await filesUnder(away)) {
    const [before = '', ...path] = named.split(sep);
    const now = lookAt(file);
    if (now !== undefined && fileOf(now) !== before) {
      originals = join(root, kept);
      await keepIn(originals, join(...path), file);
    }
  }
  return originals;
}

/**
 * What a writing left aside goes to its place, or, where something else stands
 * now, into a folder of its own that stays. Answers with that folder.
 */
export async function putBackAside(
  root: string,
  { side, kept }: Aside,
): Promise<string | null> {
  const dir = join(root, side);
  const old = join(dir, OLD);
  let originals: string | null = null;
  for (const { file, path } of await filesUnder(old)) {
    const isBack =
      leadsThere(root, path, []) &&
      (await putNew(file, join(root, path)).then(
        () => true,
        () => false,
      ));
    if (isBack) {
      continue;
    }
    originals = join(root, kept);
    await keepIn(originals, path, file);
  }
  await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  return originals;
}

async function filesUnder(
  folder: string,
): Promise<{ file: string; path: string }[]> {
  const entries = await readdir(folder, {
    withFileTypes: true,
    recursive: true,
  }).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map(({ parentPath, name }) => join(parentPath, name))
    .map((file) => ({ file, path: relative(folder, file) }));
}

/** Under its own path, or the first free name beside it. */
async function keepIn(
  folder: string,
  path: string,
  file: string,
): Promise<void> {
  let place = join(folder, path);
  for (let at = 2; lookAt(place) !== undefined; at += 1) {
    place = join(folder, `${path}.${at}`);
  }
  await moveNew(file, place);
}

/** Moved and never copied: what a program with the file open writes from now on goes along. */
async function moveNew(file: string, place: string): Promise<void> {
  await mkdir(dirname(place), { recursive: true, mode: 0o700 });
  await rename(file, place);
}

/** The changed files as this folder's own rules would write them, somewhere aside. */
async function stage(
  target: CodeFolder,
  store: CodeStore,
  tree: string,
  changes: readonly Change[],
): Promise<string> {
  const index = join(store.dir, 'next.index');
  await treeWith(store, tree, changes, index);
  const staged = join(store.dir, 'staged');
  await rm(staged, { recursive: true, force: true });
  await mkdir(staged, { recursive: true });
  const { cwd, env } = inFolder(target, store);
  await runGit(['checkout-index', '-z', '--stdin', `--prefix=${staged}/`], {
    cwd,
    env: { ...env, GIT_INDEX_FILE: index },
    config: await folderConfig(target),
    input: changes
      .filter(({ becomes }) => becomes !== null)
      .map(({ path }) => `${path}\0`)
      .join(''),
  });
  return staged;
}

/**
 * One unit: whole, or taken back and `left`, or `stuck` when somebody else
 * stands in the way of that. What stood there is moved aside before it is
 * looked at for the last time, so nothing saved until that very moment is
 * written over; it stays aside until the caller drops it.
 */
async function make(
  root: string,
  dir: string,
  unit: Unit,
  brought: ReadonlyMap<string, string>,
  isAsSeen: (path: string, at: string) => boolean,
): Promise<'made' | 'left' | 'stuck'> {
  const old = (path: string): string => join(dir, OLD, path);
  const back: (() => Promise<void>)[] = [];
  try {
    for (const { path, was } of unit) {
      if (was !== null) {
        await mkdir(dirname(old(path)), { recursive: true });
        await rename(join(root, path), old(path));
        back.unshift(async () => {
          await putNew(old(path), join(root, path));
          await rm(old(path), { force: true });
        });
        if (!isAsSeen(path, old(path))) {
          throw new Error(`${path} was changed`);
        }
      }
    }
    await dropEmpty(root, unit);
    for (const { path, becomes } of unit) {
      if (becomes !== null) {
        const place = join(root, path);
        if (!leadsThere(root, path, unit)) {
          throw new Error(`something stands in the way of ${path}`);
        }
        await putNew(brought.get(path)!, place);
        const put = stampOf(root, path, unit);
        back.unshift(async () => {
          if (stampOf(root, path, unit) !== put) {
            throw new Error(`${path} was changed`);
          }
          await rm(place, { force: true });
        });
      }
    }
  } catch {
    let isBack = true;
    for (const step of back) {
      await step().catch(() => {
        isBack = false;
      });
    }
    return isBack ? 'left' : 'stuck';
  }
  return 'made';
}

/** Puts a file where nothing stands; whatever came there first stays. */
async function putNew(file: string, place: string): Promise<void> {
  await mkdir(dirname(place), { recursive: true });
  if ((await lstat(file)).isSymbolicLink()) {
    await symlink(await readlink(file), place);
    return;
  }
  await link(file, place).catch(async (error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw error;
    }
    // A volume without hard links.
    await copyFile(file, place, constants.COPYFILE_EXCL);
  });
}

/** A copy beside its place, with the rights of the file it takes the place of. */
async function copyAs(from: string, to: string, over: string): Promise<void> {
  const [next, now] = await Promise.all([
    lstat(from),
    lstat(over).catch(() => null),
  ]);
  if (next.isSymbolicLink()) {
    await symlink(await readlink(from), to);
    return;
  }
  await copyFile(from, to);
  const runs = (mode: number): boolean => (mode & 0o111) !== 0;
  await chmod(
    to,
    now?.isFile() === true && runs(now.mode) === runs(next.mode)
      ? now.mode
      : next.mode,
  );
}

/** Folders left empty go with their files, as git has it. */
async function dropEmpty(root: string, unit: Unit): Promise<void> {
  for (const path of goingOf(unit)) {
    for (let at = dirname(path); at !== '.'; at = dirname(at)) {
      const isEmpty = await rmdir(join(root, at)).then(
        () => true,
        () => false,
      );
      if (!isEmpty) {
        break;
      }
    }
  }
}

function goingOf(unit: Unit): string[] {
  return unit
    .filter(({ was, becomes }) => was !== null && becomes === null)
    .map(({ path }) => path);
}

/** What tells one state of a path from the next; null where nothing stands but what this unit takes away. */
function stampOf(root: string, path: string, unit: Unit): string | null {
  if (!leadsThere(root, path, unit)) {
    return 'elsewhere';
  }
  const found = lookAt(join(root, path));
  const givesWay =
    found?.isDirectory() === true &&
    goingOf(unit).some((going) => going.startsWith(`${path}/`));
  return found === undefined || givesWay
    ? null
    : [fileOf(found), found.ctimeNs].join();
}

/** What stays with a file that is moved and changes with every write to it. */
function fileOf({ ino, size, mtimeNs, mode }: BigIntStats): string {
  return [ino, size, mtimeNs, mode].join();
}

function lookAt(path: string): BigIntStats | undefined {
  try {
    return lstatSync(path, { throwIfNoEntry: false, bigint: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOTDIR') {
      return undefined;
    }
    throw error;
  }
}

/** Whether the folders on the way to a path are folders, or not there yet: never a file, nor a link that leads out. */
function leadsThere(root: string, path: string, unit: Unit): boolean {
  const going = new Set(goingOf(unit));
  const above: string[] = [];
  for (let at = dirname(path); at !== '.'; at = dirname(at)) {
    above.unshift(at);
  }
  for (const at of above) {
    const found = lstatSync(join(root, at), { throwIfNoEntry: false });
    if (found?.isDirectory() !== true) {
      return found === undefined || going.has(at);
    }
  }
  return true;
}

/** Whether it says so, or says nothing against it; an answer nobody can give is a no. */
function holds(check: () => boolean | void): boolean {
  try {
    return check() !== false;
  } catch {
    return false;
  }
}

/**
 * The units turned round, for the files that are still what these made of
 * them; `left` are the units somebody went on with since. What was never made
 * is in neither.
 */
export async function turnedRound(
  target: CodeFolder,
  store: CodeStore,
  units: readonly Unit[],
): Promise<{ tree: string; back: Unit[]; left: Unit[] }> {
  const { tree } = await snapshotOf(target, store);
  const entries = await entriesOf(store, tree);
  const back: Unit[] = [];
  const left: Unit[] = [];
  for (const unit of units) {
    const round = unit.map(({ path, was, becomes }) => ({
      path,
      was: becomes,
      becomes: was,
    }));
    const standing = (path: string): string | null => {
      const entry = entries.get(path);
      return entry === undefined
        ? stampOf(target.root, path, round)
        : wordsOf(entry);
    };
    const made = unit.filter(
      ({ path, was }) => standing(path) !== wordsOf(was),
    );
    if (made.some(({ path, becomes }) => standing(path) !== wordsOf(becomes))) {
      left.push(unit);
    } else if (made.length > 0) {
      back.push(
        round.filter(({ path }) => made.some((change) => change.path === path)),
      );
    }
  }
  return { tree, back, left };
}

function wordsOf(entry: Change['was']): string | null {
  return entry === null ? null : `${entry.mode} ${entry.blob}`;
}
