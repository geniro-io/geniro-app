import { type BigIntStats, constants, lstatSync } from 'node:fs';
import {
  chmod,
  copyFile,
  link,
  lstat,
  mkdir,
  readlink,
  rename,
  rm,
  rmdir,
  symlink,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';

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
  /** A name in the folder's top for what is on its way; gone when this is done. */
  side: string;
  /** Throws once the folder is not the one this is for any more. */
  confirm: () => void;
  /** Everything is at hand and nothing is written yet: what is about to happen is noted down here. */
  before: () => Promise<void>;
}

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
  { side, confirm, before }: WriteDeps,
): Promise<Unit[]> {
  if (units.length === 0) {
    return [];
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
  const ready = units.filter(isStill);
  if (ready.length === 0) {
    return [];
  }
  confirm();
  await before();
  const dir = join(target.root, side);
  const made: Unit[] = [];
  try {
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { mode: 0o700 });
    const brought = new Map<string, string>();
    for (const { path, becomes } of ready.flat()) {
      if (becomes !== null) {
        const file = join(dir, `new-${brought.size}`);
        await copyAs(join(staged, path), file, join(target.root, path));
        brought.set(path, file);
      }
    }
    for (const unit of ready) {
      if (
        isStill(unit) &&
        isSame(confirm) &&
        (await make(target.root, dir, unit, brought))
      ) {
        made.push(unit);
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(staged, { recursive: true, force: true });
  }
  return made;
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

/** One unit; false when it could not be made, and then the folder is as it was. */
async function make(
  root: string,
  dir: string,
  unit: Unit,
  brought: ReadonlyMap<string, string>,
): Promise<boolean> {
  const [only] = unit;
  if (unit.length === 1 && only?.was && only.becomes) {
    return rename(brought.get(only.path)!, join(root, only.path)).then(
      () => true,
      () => false,
    );
  }
  const back: (() => Promise<void>)[] = [];
  try {
    for (const [at, { path, was }] of unit.entries()) {
      if (was !== null) {
        const aside = join(dir, `old-${at}`);
        await rename(join(root, path), aside);
        back.unshift(() => putNew(aside, join(root, path)));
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
        back.unshift(() => rm(place, { force: true }));
      }
    }
    for (const at of unit.keys()) {
      await rm(join(dir, `old-${at}`), { force: true });
    }
    return true;
  } catch {
    for (const step of back) {
      await step();
    }
    return false;
  }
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
    : [found.ino, found.size, found.mtimeNs, found.ctimeNs, found.mode].join();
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

function isSame(confirm: () => void): boolean {
  try {
    confirm();
    return true;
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
