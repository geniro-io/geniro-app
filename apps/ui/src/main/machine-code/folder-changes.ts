import { dirname } from 'node:path';

import { GitError, splitZ } from './code-git';
import { snapshotOf } from './code-snapshot';
import type { CodeFolder, CodeStore } from './code-store';

const NOTHING = '0'.repeat(40);
const GITLINK = '160000';
/** What `git` answers for a command it does not know in this form. */
const TOO_OLD = 129;

/** What stands at a path, in git's words. */
export interface Entry {
  mode: string;
  blob: string;
}

export interface Change {
  path: string;
  was: Entry | null;
  becomes: Entry | null;
}

/** Changes that are made together or not at all: both ends of a rename, a file that gives way to a folder. */
export type Unit = Change[];

export interface Plan {
  /** The folder as it was read for this plan. */
  tree: string;
  units: Unit[];
  /** The units that would undo what the user did, by what they are between the two commits. */
  apart: Unit[];
}

/**
 * What of the changes from one commit to another the folder can take, beside
 * what the user changed in it. Null when git here is too old for it.
 */
export async function planChanges(
  target: CodeFolder,
  store: CodeStore,
  from: string,
  to: string,
): Promise<Plan | null> {
  const { tree } = await snapshotOf(target, store);
  const [fromTree, toTree] = [await store.treeOf(from), await store.treeOf(to)];
  const base = await store.commit(fromTree, null, 'from');
  const merged = await mergeOf(
    store,
    await store.commit(tree, base, 'mine'),
    await store.commit(toTree, base, 'theirs'),
  );
  if (merged === null) {
    return null;
  }
  const laid = new Map(
    (await changesOf(store, tree, merged.tree)).map((change) => [
      change.path,
      change,
    ]),
  );
  const conflicts = new Set(merged.conflicts);
  const plan: Plan = { tree, units: [], apart: [] };
  for (const unit of await unitsOf(store, fromTree, toTree)) {
    if (
      unit.some(
        ({ path, was, becomes }) =>
          isUnder(path, conflicts) ||
          was?.mode === GITLINK ||
          becomes?.mode === GITLINK,
      )
    ) {
      plan.apart.push(unit);
      continue;
    }
    const here = unit.flatMap(({ path }) => laid.get(path) ?? []);
    if (here.length > 0) {
      plan.units.push(here);
    }
  }
  return plan;
}

/** Everything that changed between two trees, with what belongs together in one unit. */
async function unitsOf(
  store: CodeStore,
  before: string,
  after: string,
): Promise<Unit[]> {
  const changes = await changesOf(store, before, after);
  const leader = new Map(changes.map(({ path }) => [path, path]));
  const leaderOf = (path: string): string => {
    const next = leader.get(path) ?? path;
    return next === path ? path : leaderOf(next);
  };
  const join = (one: string, other: string): void => {
    leader.set(leaderOf(one), leaderOf(other));
  };
  for (const [old, renamed] of await renamesOf(store, before, after)) {
    join(old, renamed);
  }
  // Two spellings of one name are one file on most volumes of a Mac, and a file cannot stand where a folder does.
  const spelled = new Map<string, string>();
  for (const { path } of changes) {
    const key = keyOf(path);
    join(path, spelled.get(key) ?? path);
    spelled.set(key, path);
  }
  for (const { path } of changes) {
    for (let at = dirname(path); at !== '.'; at = dirname(at)) {
      join(path, spelled.get(keyOf(at)) ?? path);
    }
  }
  const units = new Map<string, Unit>();
  for (const change of changes) {
    const name = leaderOf(change.path);
    units.set(name, [...(units.get(name) ?? []), change]);
  }
  return [...units.values()];
}

function keyOf(path: string): string {
  return path.normalize('NFC').toLowerCase();
}

export async function changesOf(
  store: CodeStore,
  before: string,
  after: string,
): Promise<Change[]> {
  const fields = splitZ(
    await store.git([
      'diff-tree',
      '-r',
      '-z',
      '--raw',
      '--no-renames',
      '--no-abbrev',
      before,
      after,
    ]),
  );
  const changes: Change[] = [];
  for (let at = 0; at + 1 < fields.length; at += 2) {
    const [oldMode = '', mode = '', oldBlob = '', blob = ''] = (
      fields[at] ?? ''
    )
      .slice(1)
      .split(' ');
    changes.push({
      path: fields[at + 1] ?? '',
      was: oldBlob === NOTHING ? null : { mode: oldMode, blob: oldBlob },
      becomes: blob === NOTHING ? null : { mode, blob },
    });
  }
  return changes;
}

async function renamesOf(
  store: CodeStore,
  before: string,
  after: string,
): Promise<[string, string][]> {
  const fields = splitZ(
    await store.git([
      'diff-tree',
      '-r',
      '-z',
      '--raw',
      '-M',
      '--diff-filter=R',
      before,
      after,
    ]),
  );
  const renames: [string, string][] = [];
  for (let at = 0; at + 2 < fields.length; at += 3) {
    renames.push([fields[at + 1] ?? '', fields[at + 2] ?? '']);
  }
  return renames;
}

/** Everything in a tree, by its path. */
export async function entriesOf(
  store: CodeStore,
  tree: string,
): Promise<Map<string, Entry>> {
  const listed = splitZ(await store.git(['ls-tree', '-r', '-z', tree]));
  return new Map(
    listed.map((line) => {
      const tab = line.indexOf('\t');
      const [mode = '', , blob = ''] = line.slice(0, tab).split(' ');
      return [line.slice(tab + 1), { mode, blob }];
    }),
  );
}

/** Puts the tree with the changes in it into an index of the store's own, and names that tree. */
export async function treeWith(
  store: CodeStore,
  tree: string,
  changes: readonly Change[],
  index: string,
): Promise<string> {
  const env = { GIT_INDEX_FILE: index };
  await store.git(['read-tree', tree], { env });
  await store.git(['update-index', '-z', '--index-info'], {
    env,
    input: [
      ...changes
        .filter(({ becomes }) => becomes === null)
        .map(({ path }) => `0 ${NOTHING}\t${path}\0`),
      ...changes.flatMap(({ path, becomes }) =>
        becomes === null ? [] : `${becomes.mode} ${becomes.blob}\t${path}\0`,
      ),
    ].join(''),
  });
  return (await store.git(['write-tree'], { env })).trim();
}

async function mergeOf(
  store: CodeStore,
  mine: string,
  theirs: string,
): Promise<{ tree: string; conflicts: string[] } | null> {
  const answer = await store
    .git(
      [
        '-c',
        'merge.renames=false',
        'merge-tree',
        '--write-tree',
        '--name-only',
        '--messages',
        '-z',
        mine,
        theirs,
      ],
      { answers: [0, 1] },
    )
    .catch((error: unknown) => {
      if (error instanceof GitError && error.code === TOO_OLD) {
        return null;
      }
      throw error;
    });
  if (answer === null) {
    return null;
  }
  const [tree = '', ...rest] = answer.split('\0');
  const listed = rest.indexOf('');
  const conflicts = new Set(listed === -1 ? [] : rest.slice(0, listed));
  // Then each message: how many paths, the paths, its kind, its words.
  for (let at = listed + 1; listed !== -1 && at < rest.length;) {
    const count = Number(rest[at]);
    if (!Number.isInteger(count) || rest[at] === '') {
      break;
    }
    const kind = rest[at + count + 1] ?? '';
    if (kind.startsWith('CONFLICT')) {
      for (const path of rest.slice(at + 1, at + 1 + count)) {
        conflicts.add(path);
      }
    }
    at += count + 3;
  }
  return { tree, conflicts: [...conflicts] };
}

function isUnder(path: string, apart: ReadonlySet<string>): boolean {
  for (let at = path; at !== '.'; at = dirname(at)) {
    if (apart.has(at)) {
      return true;
    }
  }
  return false;
}
