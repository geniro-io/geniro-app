import { execFile } from 'node:child_process';
import type { BigIntStats } from 'node:fs';
import {
  chmod,
  lstat,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { canCloneFiles, cloneFilesInto } from './file-clone';
import { type ObjectFormat, withFileStats } from './git-index-stats';
import { SAFE_CONFIG } from './git-safe-config';
import { runUntilQuit, timedOut } from './run-until-quit';
import type { WorktreeLog } from './worktree-include';
import { predatesGit236, readWorktreeEntries } from './worktree-list';

const execFileAsync = promisify(execFile);

/** Long enough for a worktree checkout of a large repository. */
const GIT_TIMEOUT_MS = 120_000;

/** Held as git's own lock reason while a copy is being filled. */
export const UNFINISHED_COPY = 'geniro: this copy is still being made';

/** The most a git-lfs pointer file holds. */
const POINTER_MAX_BYTES = 1024;

const POINTER =
  /^version https:\/\/git-lfs\.github\.com\/spec\/v1\noid sha256:([0-9a-f]{64})\nsize (\d+)\n$/;

const BATCH = 400;

const MAKING_COPY = 'Making the copy';

/** A git call that only reads, or that git's own command would leave running. */
async function git(
  cwd: string,
  args: readonly string[],
  doing = 'A git call',
): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', [...SAFE_CONFIG, ...args], {
      cwd,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    throw error instanceof Error && 'killed' in error && error.killed === true
      ? timedOut(doing, GIT_TIMEOUT_MS)
      : error;
  }
}

/** A git call that writes into a copy still being made. */
function gitUntilQuit(
  cwd: string,
  args: readonly string[],
  options: { env?: NodeJS.ProcessEnv; input?: string; doing?: string } = {},
): Promise<void> {
  return runUntilQuit('git', [...SAFE_CONFIG, ...args], {
    doing: MAKING_COPY,
    ...options,
    cwd,
    timeout: GIT_TIMEOUT_MS,
  });
}

function namesOf(listing: string): string[] {
  return listing.split('\0').filter((name) => name !== '');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function eachInBatches<T>(
  items: readonly T[],
  run: (batch: T[]) => Promise<void>,
): Promise<void> {
  for (let start = 0; start < items.length; start += BATCH) {
    await run(items.slice(start, start + BATCH));
  }
}

/** The repository's LFS store, or null when a copy at `path` cannot share disk blocks with it. */
async function shareableStore(
  folder: string,
  path: string,
): Promise<string | null> {
  if (process.env.GIT_LFS_SKIP_SMUDGE !== undefined) {
    return null;
  }
  try {
    const common = await git(folder, [
      'rev-parse',
      '--path-format=absolute',
      '--git-common-dir',
    ]);
    const store = join(common.trim(), 'lfs', 'objects');
    if (!(await canCloneFiles(store, dirname(path)))) {
      return null;
    }
    const filters = await git(folder, [
      'config',
      '--get-regexp',
      '^filter\\.lfs\\.(process|smudge)$',
    ]);
    const version = await git(folder, ['version']);
    return filters.includes('--skip') || predatesGit236(version) ? null : store;
  } catch {
    return null;
  }
}

/** One LFS file the checkout left as its pointer. */
interface PointerFile {
  name: string;
  mode: number;
  /** Its content in the store, null when the store does not hold it whole. */
  object: string | null;
}

async function readPointerFile(
  worktree: string,
  store: string,
  name: string,
): Promise<PointerFile | null> {
  const path = join(worktree, name);
  const found = await lstat(path).catch(() => null);
  if (
    found === null ||
    !found.isFile() ||
    found.size === 0 ||
    found.size > POINTER_MAX_BYTES
  ) {
    return null;
  }
  const [, oid, size] = POINTER.exec(await readFile(path, 'utf8')) ?? [];
  const object =
    oid === undefined
      ? null
      : join(store, oid.slice(0, 2), oid.slice(2, 4), oid);
  const stored = object === null ? null : await lstat(object).catch(() => null);
  return {
    name,
    mode: found.mode & 0o777,
    object: stored?.size === Number(size) ? object : null,
  };
}

async function pointerFilesIn(
  worktree: string,
  store: string,
): Promise<PointerFile[]> {
  const names = namesOf(
    await git(worktree, ['ls-files', '-z', ':(attr:filter=lfs)']),
  );
  const pointers: PointerFile[] = [];
  await eachInBatches(names, async (batch) => {
    const read = await Promise.all(
      batch.map((name) => readPointerFile(worktree, store, name)),
    );
    pointers.push(...read.filter((pointer) => pointer !== null));
  });
  return pointers;
}

/** Puts a clone of its stored content in place of each pointer, noting in `stats` how the file then stands. */
async function cloneOverPointers(
  worktree: string,
  gitDir: string,
  pointers: readonly PointerFile[],
  stats: Map<string, BigIntStats>,
): Promise<void> {
  const stage = await mkdtemp(join(gitDir, 'lfs-'));
  try {
    // `cp` names each clone after its object, so files of one content take turns.
    let waiting = pointers.filter((pointer) => pointer.object !== null);
    while (waiting.length > 0) {
      const turn = new Map<string, PointerFile>();
      const later: PointerFile[] = [];
      for (const pointer of waiting) {
        const object = pointer.object!;
        if (turn.has(object)) {
          later.push(pointer);
        } else {
          turn.set(object, pointer);
        }
      }
      await eachInBatches([...turn], async (batch) => {
        await cloneFilesInto(
          stage,
          batch.map(([object]) => object),
        );
        await Promise.all(
          batch.map(async ([object, { name, mode }]) => {
            const staged = join(stage, basename(object));
            const target = join(worktree, name);
            await chmod(staged, mode);
            await rename(staged, target);
            stats.set(name, await lstat(target, { bigint: true }));
          }),
        );
      });
      waiting = later;
    }
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

async function recordInIndex(
  worktree: string,
  gitDir: string,
  stats: ReadonlyMap<string, BigIntStats>,
): Promise<void> {
  const format = await git(worktree, ['rev-parse', '--show-object-format']);
  const path = join(gitDir, 'index');
  const index = withFileStats(
    await readFile(path),
    format.trim() as ObjectFormat,
    stats,
  );
  if (index !== null) {
    await writeFile(`${path}.lock`, index, { flag: 'wx' });
    await rename(`${path}.lock`, path);
  }
}

/**
 * Whether the user or the repository says which LFS files a checkout gets
 * (`lfs.fetchinclude`, `lfs.fetchexclude`): git-lfs then keeps the pointer of
 * every other one, also where the store holds its content.
 */
async function choosesLfsFiles(worktree: string): Promise<boolean> {
  const says = (source: readonly string[]): Promise<boolean> =>
    git(worktree, [
      'config',
      ...source,
      '--get-regexp',
      '^lfs\\.fetch(include|exclude)$',
    ]).then(
      () => true,
      () => false,
    );
  return (await says([])) || says(['--blob', ':.lfsconfig']);
}

/**
 * Give every LFS file its content: a clone of the stored object where the
 * store holds it, and git's own checkout, which downloads, for every other one
 * and for each clone git does not take as unchanged.
 */
async function fillLfsFiles(
  worktree: string,
  store: string,
  log: WorktreeLog,
): Promise<void> {
  const gitDir = (
    await git(worktree, ['rev-parse', '--absolute-git-dir'])
  ).trim();
  const pointers = await pointerFilesIn(worktree, store);
  const cloned = new Map<string, BigIntStats>();
  try {
    if (!(await choosesLfsFiles(worktree))) {
      await cloneOverPointers(worktree, gitDir, pointers, cloned);
      await recordInIndex(worktree, gitDir, cloned);
    }
  } catch (error) {
    log(
      'warn',
      `git checks out the LFS files of ${worktree} itself: ${messageOf(error)}`,
    );
  }
  const changed = new Set(
    namesOf(await git(worktree, ['diff-files', '--name-only', '-z'])),
  );
  const left = pointers
    .map(({ name }) => name)
    .filter((name) => !cloned.has(name) || changed.has(name));
  if (left.length > 0) {
    await eachInBatches(left, async (batch) => {
      await Promise.all(
        batch.map((name) => rm(join(worktree, name), { force: true })),
      );
    });
    await gitUntilQuit(
      worktree,
      [
        '--literal-pathspecs',
        'restore',
        '--pathspec-from-file=-',
        '--pathspec-file-nul',
      ],
      { input: left.join('\0'), doing: 'Getting the Git LFS files' },
    );
  }
  log(
    'info',
    `${pointers.length - left.length} of ${pointers.length} LFS files of ${worktree} share disk space with ${store}`,
  );
}

/**
 * The folder goes first and git's record, which holds the lock, only after it:
 * a folder that could not be removed is still known as unfinished next time.
 * Tried again for a while, since what filled it may take a moment to end.
 */
async function removeUnfinishedCopy(
  folder: string,
  path: string,
): Promise<void> {
  await rm(path, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 100,
  });
  // Twice: git removes a locked worktree no other way.
  await git(folder, ['worktree', 'remove', '--force', '--force', '--', path]);
}

/** Removes a copy nobody worked in yet, whatever git still holds of it. */
export async function discardCopy(folder: string, path: string): Promise<void> {
  const entries = await readWorktreeEntries((args) =>
    git(folder, args).catch(() => null),
  );
  if (entries?.some((entry) => entry.path === path)) {
    await removeUnfinishedCopy(folder, path);
  } else {
    await rm(path, { recursive: true, force: true });
  }
}

/** Clears what is left at `path` of a copy the app was stopped in the middle of making. */
export async function clearUnfinishedCopy(
  folder: string,
  path: string,
): Promise<void> {
  const entries = await readWorktreeEntries((args) =>
    git(folder, args).catch(() => null),
  );
  if (
    entries?.some(
      (entry) => entry.path === path && entry.lockReason === UNFINISHED_COPY,
    )
  ) {
    await removeUnfinishedCopy(folder, path);
  }
}

/**
 * `git worktree add`, whose LFS files share disk space with the repository's
 * own store where the disk can do that (user decision 2026-12-31: always, with
 * no setting). Anywhere else it is git's plain command.
 *
 * The copy is locked under a reason of its own until it is whole, so one cut
 * short is never taken for the task's work. The `post-checkout` hook then runs
 * on the finished files, and one that fails leaves the copy standing, both as
 * in git's own command.
 */
export async function addFullCopy(
  folder: string,
  path: string,
  checkout: readonly string[],
  log: WorktreeLog,
): Promise<void> {
  const store = await shareableStore(folder, path);
  if (store === null) {
    await git(folder, ['worktree', 'add', ...checkout], MAKING_COPY);
    return;
  }
  await gitUntilQuit(folder, [
    'worktree',
    'add',
    '--no-checkout',
    '--lock',
    '--reason',
    UNFINISHED_COPY,
    ...checkout,
  ]);
  try {
    await gitUntilQuit(
      path,
      ['reset', '--hard', '--quiet', '--no-recurse-submodules'],
      { env: { ...process.env, GIT_LFS_SKIP_SMUDGE: '1' } },
    );
    await fillLfsFiles(path, store, log);
    await git(folder, ['worktree', 'unlock', '--', path]);
  } catch (error) {
    await removeUnfinishedCopy(folder, path).catch((left: unknown) => {
      log(
        'warn',
        `the unfinished copy ${path} is removed on the next start: ${messageOf(left)}`,
      );
    });
    throw error;
  }
  const head = (await git(path, ['rev-parse', 'HEAD'])).trim();
  await git(
    path,
    [
      ...['hook', 'run', '--ignore-missing', 'post-checkout', '--'],
      ...['0'.repeat(head.length), head, '1'],
    ],
    'The post-checkout hook',
  );
}
