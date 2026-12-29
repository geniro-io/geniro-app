import { lstatSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { z } from 'zod';

import { MACHINE_IPC } from '../../shared/contracts';
import { SAFE_CONFIG } from '../git-safe-config';
import { readWorktreeEntries } from '../worktree-list';
import { askGit, GitError, runGit, splitZ } from './code-git';
import type { AskMachine } from './code-send';
import { inFolder, snapshotOf } from './code-snapshot';
import {
  checkoutIdOf,
  type CodeFolder,
  codeFolderOf,
  CodeStore,
  takeBundle,
} from './code-store';
import {
  type CodePlace,
  MAX_COMMITS_NAMED,
  type Packed,
  packedSchema,
  type PackInput,
  type ReadPieceInput,
} from './code-wire';
import { codeRoot, putPiece } from './pieces';

const PACK_TIMEOUT_MS = 10 * 60_000;
/** Paths named at most; the count beside them is whole. */
const MAX_NAMED = 200;
const NAMES = 50;
const NOTHING = '0'.repeat(40);
/** What `git` answers for a command it does not know in this form. */
const TOO_OLD = 129;

const keptSchema = z.object({
  /** The state of the chat's folder that is in the user's; null before the first time. */
  brought: z.object({ head: z.string(), tip: z.string() }).nullable(),
  branch: z.object({ name: z.string(), tip: z.string() }).nullable(),
  /** The user's folder around the last bringing, as commits. */
  undo: z
    .object({
      before: z.string(),
      after: z.string(),
      brought: z.object({ head: z.string(), tip: z.string() }).nullable(),
    })
    .nullable(),
});
type Kept = z.infer<typeof keptSchema>;

export interface BringRequest {
  runId: string;
  /** The user's folder the chat was started in. */
  folder: string;
  /** Which folder stood there then ({@link checkoutIdOf}). */
  checkout: string | null;
  place: CodePlace;
}

/** What one press did to the user's folder. */
export interface BroughtCode {
  /** The branch of this Mac the work is on; null where there is no repository. */
  branch: string | null;
  /** Files written, changed or removed in the folder. */
  files: number;
  /** What was left as it is here, or could not come. */
  left: string[];
  leftCount: number;
  /** The folder has everything already. */
  nothingNew: boolean;
  /** The work is on the branch alone: git here cannot put two versions together. */
  branchOnly: boolean;
  canUndo: boolean;
}

/** The repository of Geniro's own that remembers what of a chat was brought to this Mac. */
function storeDir(runId: string): string {
  return join(codeRoot(), `${runId}.git`);
}

export async function forgetBrought(runId: string): Promise<void> {
  await rm(storeDir(runId), { recursive: true, force: true });
}

/**
 * Puts the agent's work on a branch of the user's repository and into the
 * folder the chat was started in. What the user changed meanwhile is put
 * together with it, or stays the user's and is named.
 */
export async function bringChat(
  { runId, folder, checkout, place }: BringRequest,
  ask: AskMachine,
): Promise<BroughtCode> {
  const { target, store, kept } = await openStore(runId, folder, checkout);
  const have = [
    ...(kept.brought === null ? [] : [kept.brought.tip, kept.brought.head]),
    ...(place.work === null ? [] : [place.work]),
    place.head,
    ...(await ownCommits(target)),
  ].slice(0, MAX_COMMITS_NAMED);
  const input: PackInput = { runId, have: await store.knows(have) };
  const packed = packedSchema.parse(
    await ask(MACHINE_IPC.packChat, [input], PACK_TIMEOUT_MS),
  );
  await fetchPacked(runId, store, packed, ask);

  const from = kept.brought ?? { head: place.head, tip: packed.start };
  const now = { head: packed.head, tip: packed.tip };
  const isSame =
    (await store.treeOf(from.tip)) === (await store.treeOf(now.tip));
  const stays = [
    ...packed.nested.map((path) => `${path}/`),
    ...packed.local.filter((path) => !standsAt(target.root, path)),
  ];
  if (isSame && from.head === now.head) {
    return {
      ...said(kept, 0, stays),
      nothingNew: true,
      canUndo: kept.undo !== null,
    };
  }
  const branch = await keepBranch(target, store, runId, now.tip, kept.branch);
  const laid = await layChanges(target, store, from.tip, now.tip);
  const next: Kept = {
    brought: laid === null ? kept.brought : now,
    branch,
    undo:
      laid === null || laid.files === 0
        ? kept.undo
        : { before: laid.before, after: laid.after, brought: kept.brought },
  };
  await keep(store, next);
  return {
    ...said(next, laid?.files ?? 0, [...(laid?.left ?? []), ...stays]),
    branchOnly: laid === null,
  };
}

/** Takes out of the folder what the last bringing put there, except where the user went on with it. */
export async function undoBring({
  runId,
  folder,
  checkout,
}: Omit<BringRequest, 'place'>): Promise<BroughtCode> {
  const { target, store, kept } = await openStore(runId, folder, checkout);
  if (kept.undo === null) {
    throw new Error('There is nothing left to take back');
  }
  const laid = await layChanges(
    target,
    store,
    kept.undo.after,
    kept.undo.before,
  );
  const next: Kept = { ...kept, brought: kept.undo.brought, undo: null };
  await keep(store, next);
  return said(next, laid?.files ?? 0, laid?.left ?? []);
}

function said({ branch, undo }: Kept, files: number, left: string[]) {
  return {
    branch: branch?.name ?? null,
    files,
    left: left.slice(0, MAX_NAMED),
    leftCount: left.length,
    nothingNew: false,
    branchOnly: false,
    canUndo: undo !== null,
  };
}

async function openStore(
  runId: string,
  folder: string,
  checkout: string | null,
): Promise<{ target: CodeFolder; store: CodeStore; kept: Kept }> {
  const target = await codeFolderOf(folder);
  if (checkoutIdOf(target) !== checkout) {
    throw new Error(
      `${folder} is not the folder this chat was started in: another one stands there now`,
    );
  }
  await mkdir(codeRoot(), { recursive: true, mode: 0o700 });
  const store = await CodeStore.open(storeDir(runId), target);
  const stored = await readFile(join(store.dir, 'geniro.json'), 'utf8').catch(
    () => null,
  );
  return {
    target,
    store,
    kept:
      stored === null
        ? { brought: null, branch: null, undo: null }
        : keptSchema.parse(JSON.parse(stored)),
  };
}

function keep(store: CodeStore, kept: Kept): Promise<void> {
  return writeFile(join(store.dir, 'geniro.json'), JSON.stringify(kept));
}

/** Where the branches of the user's repository stand, so nothing the user has is fetched. */
async function ownCommits({ root, repository }: CodeFolder): Promise<string[]> {
  if (repository === null) {
    return [];
  }
  const listed = await askGit(
    [
      'for-each-ref',
      '--sort=-committerdate',
      `--count=${MAX_COMMITS_NAMED}`,
      '--format=%(objectname)',
      'refs/heads',
      'refs/remotes',
    ],
    { cwd: root, config: SAFE_CONFIG },
  );
  return listed?.split('\n') ?? [];
}

async function fetchPacked(
  runId: string,
  store: CodeStore,
  { bytes, tip }: Packed,
  ask: AskMachine,
): Promise<void> {
  if (bytes > 0) {
    const name = 'incoming';
    let offset = 0;
    while (offset < bytes) {
      const input: ReadPieceInput = { runId, offset };
      const piece = Buffer.from(
        z.base64().parse(await ask(MACHINE_IPC.readCode, [input])),
        'base64',
      );
      if (piece.length === 0) {
        throw new Error('a part of the code got lost on its way');
      }
      await putPiece(store.dir, name, offset, piece);
      offset += piece.length;
    }
    const file = join(store.dir, name);
    await takeBundle(store.dir, file, 'in', { GIT_DIR: store.dir });
    await rm(file, { force: true });
  }
  if ((await store.knows([tip])).length === 0) {
    throw new Error('the code that came is not whole');
  }
}

/** The work under a branch of its own: never one the user moved, checked out or made. */
async function keepBranch(
  { root, repository }: CodeFolder,
  store: CodeStore,
  runId: string,
  tip: string,
  kept: Kept['branch'],
): Promise<Kept['branch']> {
  if (repository === null) {
    return null;
  }
  const call = { cwd: root, config: SAFE_CONFIG };
  const taken = new Set(
    (await readWorktreeEntries((args) => askGit(args, call)))?.map(
      ({ branch }) => branch,
    ),
  );
  await store.git(['update-ref', 'refs/geniro/tip', tip]);
  for (let at = 1; at <= NAMES; at += 1) {
    const name = `geniro/chat-${runId.slice(0, 8)}${at === 1 ? '' : `-${at}`}`;
    const ref = `refs/heads/${name}`;
    const stands = await askGit(['rev-parse', '--verify', '-q', ref], call);
    const isOurs = kept?.name === name && kept.tip === stands;
    if ((stands !== null && !isOurs) || taken.has(ref)) {
      continue;
    }
    await runGit(
      [
        'fetch',
        '--quiet',
        '--no-tags',
        '--no-write-fetch-head',
        '--no-auto-maintenance',
        '--no-recurse-submodules',
        store.dir,
        `+refs/geniro/tip:${ref}`,
      ],
      {
        cwd: root,
        config: [...SAFE_CONFIG, '-c', 'protocol.file.allow=always'],
      },
    );
    return { name, tip };
  }
  throw new Error(`this repository has too many branches of this chat`);
}

interface Laid {
  /** The folder before and after, as commits of the store. */
  before: string;
  after: string;
  files: number;
  left: string[];
}

interface Change {
  path: string;
  mode: string;
  blob: string;
  isNew: boolean;
}

/**
 * Brings what changed between two commits into the folder, beside what the user
 * changed in it. A path that cannot be both stays the user's and is named. All
 * of the rest is written, or nothing is. Null when git here is too old for it.
 */
async function layChanges(
  target: CodeFolder,
  store: CodeStore,
  from: string,
  to: string,
): Promise<Laid | null> {
  const { tree } = await snapshotOf(target, store);
  const [fromTree, toTree] = [await store.treeOf(from), await store.treeOf(to)];
  const base = await store.commit(fromTree, null, 'from');
  const mine = await store.commit(tree, base, 'mine');
  const theirs = await store.commit(toTree, base, 'theirs');
  const merged = await mergeOf(store, mine, theirs);
  if (merged === null) {
    return null;
  }
  const wanted = await changesOf(store, fromTree, toTree);
  const apart = new Set(merged.conflicts);
  const changes = (await changesOf(store, tree, merged.tree)).filter(
    ({ path, mode }) => {
      if (isUnder(path, apart)) {
        return false;
      }
      if (mode === '160000') {
        apart.add(path);
        return false;
      }
      return true;
    },
  );
  const goes = new Set(
    changes.filter(({ blob }) => blob === NOTHING).map(({ path }) => path),
  );
  const laid = changes.filter(({ path, isNew }) => {
    const isBlocked = isNew && inTheWay(target.root, path, goes);
    if (isBlocked) {
      apart.add(path);
    }
    return !isBlocked;
  });
  const after = await treeWith(store, tree, laid);
  await putInFolder(target, store, tree, after);
  return {
    before: mine,
    after: await store.commit(after, null, 'after'),
    files: laid.length,
    left: wanted
      .map(({ path }) => path)
      .filter((path) => isUnder(path, apart))
      .toSorted(),
  };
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

async function changesOf(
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
    const [was = '', mode = '', , blob = ''] = (fields[at] ?? '')
      .slice(1)
      .split(' ');
    changes.push({
      path: fields[at + 1] ?? '',
      mode,
      blob,
      isNew: was === '000000',
    });
  }
  return changes;
}

function isUnder(path: string, apart: ReadonlySet<string>): boolean {
  for (let at = path; at !== '.'; at = dirname(at)) {
    if (apart.has(at)) {
      return true;
    }
  }
  return false;
}

/** Whether something of the user's git does not know stands where a new file would. */
function inTheWay(
  root: string,
  path: string,
  goes: ReadonlySet<string>,
): boolean {
  if (standsAt(root, path)) {
    return true;
  }
  for (let at = dirname(path); at !== '.'; at = dirname(at)) {
    const found = lstatSync(join(root, at), { throwIfNoEntry: false });
    if (found !== undefined && !found.isDirectory() && !goes.has(at)) {
      return true;
    }
  }
  return false;
}

function standsAt(root: string, path: string): boolean {
  try {
    return lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined;
  } catch {
    return false;
  }
}

/** The tree with the changes in it. */
async function treeWith(
  store: CodeStore,
  tree: string,
  changes: readonly Change[],
): Promise<string> {
  const env = { GIT_INDEX_FILE: join(store.dir, 'next.index') };
  await store.git(['read-tree', tree], { env });
  const removed = changes.filter(({ blob }) => blob === NOTHING);
  const put = changes.filter(({ blob }) => blob !== NOTHING);
  await store.git(['update-index', '-z', '--index-info'], {
    env,
    input: [
      ...removed.map(({ path }) => `0 ${NOTHING}\t${path}\0`),
      ...put.map(({ path, mode, blob }) => `${mode} ${blob}\t${path}\0`),
    ].join(''),
  });
  return (await store.git(['write-tree'], { env })).trim();
}

/** Writes the difference into the folder; git refuses the whole of it when a file changed under its hands. */
async function putInFolder(
  target: CodeFolder,
  store: CodeStore,
  before: string,
  after: string,
): Promise<void> {
  if (before === after) {
    return;
  }
  const { cwd, env } = inFolder(target, store);
  const call = {
    cwd,
    env,
    config: [...SAFE_CONFIG, '-c', 'core.splitIndex=false'],
  };
  await runGit(['update-index', '-q', '--refresh'], {
    ...call,
    answers: [0, 1],
  });
  await runGit(['read-tree', '-m', '-u', before, after], call).catch(
    (error: unknown) => {
      throw new Error(
        `Nothing was changed in ${target.root}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    },
  );
}
