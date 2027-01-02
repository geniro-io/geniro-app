import { existsSync, lstatSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import { MACHINE_IPC } from '../../shared/contracts';
import { SAFE_CONFIG } from '../git-safe-config';
import { readWorktreeEntries } from '../worktree-list';
import { askGit, runGit } from './code-git';
import type { AskMachine } from './code-send';
import {
  checkoutIdOf,
  type CodeFolder,
  codeFolderOf,
  CodeStore,
  leadsInto,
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
import { changesOf, planChanges, treeWith, type Unit } from './folder-changes';
import {
  type Aside,
  bringWrittenBack,
  putBackAside,
  turnedRound,
  writeUnits,
} from './folder-write';
import { codeRoot, putPiece } from './pieces';
import { Turns } from './turns';

const PACK_TIMEOUT_MS = 10 * 60_000;
/** Paths named at most; the count beside them is whole. */
const MAX_NAMED = 200;
const NAMES = 50;
const NOTHING = '0'.repeat(40);
const entrySchema = z.object({ mode: z.string(), blob: z.string() }).nullable();
const unitSchema = z.array(
  z.object({ path: z.string(), was: entrySchema, becomes: entrySchema }),
);
/** The chat's folder as it last came; null before the first time. */
const broughtSchema = z
  .object({
    head: z.string(),
    tip: z.string(),
    /** The part of it the user's folder took: what was left is offered again. */
    taken: z.string(),
  })
  .nullable();
const keptSchema = z.object({
  brought: broughtSchema,
  branch: z.object({ name: z.string(), tip: z.string() }).nullable(),
  /** What the last bringing did to the user's folder, noted down before the first file is written. */
  undo: z
    .object({
      units: z.array(unitSchema),
      brought: broughtSchema,
      /** The bringing did not come to its end: which of the units it made is not known. */
      isOpen: z.boolean().optional(),
    })
    .nullable(),
});
type Kept = z.infer<typeof keptSchema>;

/** Two chats may have been started in one folder: only one of them writes at a time. */
const folders = new Turns();
/** Two presses for one chat: the second begins with what the first one left. */
const chats = new Turns();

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
  /** Where the user's own files wait that could not be put back to their places; null when there are none. */
  originals: string | null;
}

/** The repository of Geniro's own that remembers what of a chat was brought to this Mac. */
function storeDir(runId: string): string {
  return join(codeRoot(), `${runId}.git`);
}

export async function forgetBrought(runId: string): Promise<void> {
  const root = await readFile(rootNote(runId), 'utf8').catch(() => null);
  if (root !== null && existsSync(root)) {
    await bringWrittenBack(root, asideOf(runId));
  }
  await rm(storeDir(runId), { recursive: true, force: true });
}

/** Names the user's folder, for when only the chat's id is known. */
function rootNote(runId: string): string {
  return join(storeDir(runId), 'folder');
}

/**
 * Puts the agent's work on a branch of the user's repository and into the
 * folder the chat was started in. What the user changed meanwhile is put
 * together with it, or stays the user's and is named.
 */
export function bringChat(
  request: BringRequest,
  ask: AskMachine,
): Promise<BroughtCode> {
  return chats.run(request.runId, () => bring(request, ask));
}

async function bring(
  { runId, folder, checkout, place }: BringRequest,
  ask: AskMachine,
): Promise<BroughtCode> {
  const { target, store, kept, confirm } = await openStore(
    runId,
    folder,
    checkout,
  );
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

  const isSent =
    kept.brought?.head === packed.head &&
    (await isAlike(store, kept.brought.tip, packed.tip));
  const tip = isSent ? (kept.brought?.tip ?? packed.tip) : packed.tip;
  const taken = kept.brought?.taken ?? packed.start;
  const stays = [
    ...packed.nested.map((path) => `${path}/`),
    ...packed.local.filter((path) => !standsAt(target.root, path)),
  ];
  if (
    (await isAlike(store, taken, tip)) &&
    (isSent || packed.head === place.head)
  ) {
    return {
      ...said(kept, 0, stays),
      nothingNew: true,
      canUndo: kept.undo !== null,
    };
  }
  return folders.run(target.root, async () => {
    confirm();
    const aside = asideOf(runId);
    const found = await foundAside(target.root, aside);
    const branch = await keepBranch(target, store, runId, tip, {
      kept: kept.branch,
      confirm,
    });
    const onBranch: Kept = { ...kept, branch };
    await keep(store, onBranch);
    const plan = await planChanges(target, store, taken, tip);
    if (plan === null) {
      return {
        ...said(onBranch, 0, stays),
        branchOnly: true,
        originals: found,
      };
    }
    const undoing = (units: readonly Unit[]): NonNullable<Kept['undo']> =>
      kept.undo?.isOpen === true
        ? {
            units: together(kept.undo.units, units),
            brought: kept.undo.brought,
          }
        : { units: [...units], brought: kept.brought };
    const { made, stuck, originals } = await writeUnits(
      target,
      store,
      plan.tree,
      plan.units,
      {
        aside,
        confirm,
        before: () =>
          keep(store, {
            ...onBranch,
            undo: { ...undoing(plan.units), isOpen: true },
          }),
      },
    ).catch(async (error: unknown) => {
      await keep(store, onBranch);
      throw new Error(
        `Nothing was changed in ${target.root}${branch === null ? '' : `, and the work is on the branch ${branch.name}`}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    });
    const written = new Set(made);
    const left = [
      ...plan.apart,
      ...plan.units.filter((unit) => !written.has(unit)),
    ].flatMap((unit) => unit.map(({ path }) => path));
    const next: Kept = {
      brought: {
        head: packed.head,
        tip,
        taken: await takenOf(store, taken, tip, new Set(left)),
      },
      branch,
      undo:
        made.length + stuck.length === 0
          ? kept.undo
          : undoing([...made, ...stuck]),
    };
    await keep(store, next);
    const differs = new Set(
      (await changesOf(store, plan.tree, tip)).map(({ path }) => path),
    );
    const partly = new Set(stuck.flat().map(({ path }) => path));
    return {
      ...said(next, made.flat().length, [
        ...left
          .filter((path) => differs.has(path) || partly.has(path))
          .toSorted(),
        ...stays,
      ]),
      originals: originals ?? found,
    };
  });
}

/** Takes out of the folder what the last bringing put there: the files that are still just as it left them. */
export function undoBring(
  request: Omit<BringRequest, 'place'>,
): Promise<BroughtCode> {
  return chats.run(request.runId, () => undo(request));
}

async function undo({
  runId,
  folder,
  checkout,
}: Omit<BringRequest, 'place'>): Promise<BroughtCode> {
  const { target, store, kept, confirm } = await openStore(
    runId,
    folder,
    checkout,
  );
  const { undo: last } = kept;
  if (last === null) {
    throw new Error('There is nothing left to take back');
  }
  return folders.run(target.root, async () => {
    confirm();
    const aside = asideOf(runId);
    const found = await foundAside(target.root, aside);
    const { tree, back, left } = await turnedRound(target, store, last.units);
    const { made, originals } = await writeUnits(target, store, tree, back, {
      aside,
      confirm,
      before: async () => undefined,
    }).catch((error: unknown) => {
      throw new Error(
        `Nothing was changed in ${target.root}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    });
    const written = new Set(made);
    const failed = back.filter((unit) => !written.has(unit));
    const next: Kept = {
      ...kept,
      brought: last.brought,
      undo:
        failed.length === 0
          ? null
          : { units: failed.map(turned), brought: last.brought },
    };
    await keep(store, next);
    return {
      ...said(
        next,
        made.flat().length,
        [...left, ...failed]
          .flatMap((unit) => unit.map(({ path }) => path))
          .toSorted(),
      ),
      originals: originals ?? found,
    };
  });
}

/** What the folder has of the chat's now: all of it but the paths that were left. */
async function takenOf(
  store: CodeStore,
  before: string,
  tip: string,
  left: ReadonlySet<string>,
): Promise<string> {
  const kept: Unit = (await changesOf(store, before, tip))
    .filter(({ path }) => left.has(path))
    .map(({ path, was, becomes }) => ({ path, was: becomes, becomes: was }));
  const tree = await treeWith(
    store,
    await store.treeOf(tip),
    kept,
    join(store.dir, 'next.index'),
  );
  return store.commit(tree, null, 'taken');
}

async function isAlike(
  store: CodeStore,
  one: string,
  other: string,
): Promise<boolean> {
  return (await store.treeOf(one)) === (await store.treeOf(other));
}

/** Where the user finds what earlier bringings left aside, or null when that is nothing. */
async function foundAside(root: string, aside: Aside): Promise<string | null> {
  const back = await putBackAside(root, aside);
  return (await bringWrittenBack(root, aside)) ?? back;
}

/** Where the user's files go for the moment others are put in place, and after it. */
function asideOf(runId: string): Aside {
  return {
    side: `.geniro-${runId}`,
    kept: `.geniro-kept-${runId.slice(0, 8)}`,
    away: join(storeDir(runId), 'originals'),
  };
}

function turned(unit: Unit): Unit {
  return unit.map(({ path, was, becomes }) => ({
    path,
    was: becomes,
    becomes: was,
  }));
}

/** What two bringings did, one after the other, as one to take back. */
function together(first: readonly Unit[], then: readonly Unit[]): Unit[] {
  const before = new Map(first.flat().map((change) => [change.path, change]));
  const again = new Set(then.flat().map(({ path }) => path));
  return [
    ...first
      .map((unit) => unit.filter(({ path }) => !again.has(path)))
      .filter((unit) => unit.length > 0),
    ...then.map((unit) =>
      unit.map((change) => ({
        ...change,
        was: (before.get(change.path) ?? change).was,
      })),
    ),
  ];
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
    originals: null,
  };
}

async function openStore(
  runId: string,
  folder: string,
  checkout: string | null,
): Promise<{
  target: CodeFolder;
  store: CodeStore;
  kept: Kept;
  confirm: () => void;
}> {
  const target = await codeFolderOf(folder);
  const confirm = (): void => {
    if (!leadsInto(target, folder) || checkoutIdOf(target) !== checkout) {
      throw new Error(
        `${folder} is not the folder this chat was started in: another one stands there now`,
      );
    }
  };
  confirm();
  await mkdir(codeRoot(), { recursive: true, mode: 0o700 });
  const store = await CodeStore.open(storeDir(runId), target);
  await writeFile(rootNote(runId), target.root);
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
    confirm,
  };
}

async function keep(store: CodeStore, kept: Kept): Promise<void> {
  const path = join(store.dir, 'geniro.json');
  await writeFile(`${path}.new`, JSON.stringify(kept), { flush: true });
  await rename(`${path}.new`, path);
}

function standsAt(root: string, path: string): boolean {
  try {
    return lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined;
  } catch {
    return false;
  }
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
  { kept, confirm }: { kept: Kept['branch']; confirm: () => void },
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
  confirm();
  await runGit(
    [
      'fetch',
      '--quiet',
      '--no-tags',
      '--no-write-fetch-head',
      '--no-auto-maintenance',
      '--no-recurse-submodules',
      store.dir,
      'refs/geniro/tip',
    ],
    {
      cwd: root,
      config: [...SAFE_CONFIG, '-c', 'protocol.file.allow=always'],
    },
  );
  for (let at = 1; at <= NAMES; at += 1) {
    const name = `geniro/chat-${runId.slice(0, 8)}${at === 1 ? '' : `-${at}`}`;
    const ref = `refs/heads/${name}`;
    const stands = await askGit(['rev-parse', '--verify', '-q', ref], call);
    if (stands === tip) {
      return { name, tip };
    }
    const isOurs =
      stands === null || (kept?.name === name && kept.tip === stands);
    confirm();
    if (
      isOurs &&
      !taken.has(ref) &&
      (await moveBranch(root, ref, tip, stands))
    ) {
      return { name, tip };
    }
  }
  throw new Error(`this repository has too many branches of this chat`);
}

/** Moves a branch only from where it was seen last; null for one that is made. */
export function moveBranch(
  root: string,
  ref: string,
  to: string,
  from: string | null,
): Promise<boolean> {
  return runGit(['update-ref', ref, to, from ?? NOTHING], {
    cwd: root,
    config: SAFE_CONFIG,
  }).then(
    () => true,
    () => false,
  );
}
