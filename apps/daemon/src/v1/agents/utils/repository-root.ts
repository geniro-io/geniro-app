import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { lstat, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, normalize, resolve } from 'node:path';

/**
 * The REPOSITORY a folder belongs to: the nearest folder at or above it
 * holding a `.git` entry — and for a git WORKTREE, the MAIN repository the
 * worktree was cut from — or the folder itself when it is in no repository.
 *
 * Agent-agnostic git semantics, and two readers need exactly this answer:
 * claude keys its per-project state by it (`claudeProjectKey`, which carries
 * the probe and the bundle transcription this was written from), and the
 * Stats page files spend under it, so a task's worktree is counted as the
 * project it works on rather than as a project of its own.
 *
 * - the starting folder is its real path, NFC-normalized — so a symlinked or
 *   `/tmp`-style path resolves to where it really is;
 * - walk UP from it for the first `.git` ENTRY, a directory or a file, a
 *   symlink counting when it names either;
 * - that root's `.git`, when it is a FILE naming a worktree gitdir, is followed
 *   back to the repository it belongs to — only after the gitdir's own
 *   `commondir` and `gitdir` files agree that it is one, so a stray or
 *   hand-written `gitdir:` line resolves to the folder itself;
 * - and the result is `path.normalize`d.
 *
 * Never throws. A folder that cannot be resolved answers as itself.
 */
export async function repositoryRootOf(cwd: string): Promise<string> {
  const start = await realFolderOf(cwd);
  const root = await gitRootOf(start);
  return normalize(root === null ? start : await canonicalRootOf(root));
}

/**
 * The MAIN repository a folder inside a linked git worktree belongs to, or
 * null when the folder is not inside one — a folder in an ordinary checkout,
 * in no repository, or that no longer exists.
 *
 * Narrower than {@link repositoryRootOf} on purpose: it never folds an
 * ordinary subfolder into its repository's root, so a caller can treat a
 * worktree as its repository without re-filing every folder that happens to
 * sit inside one (a home directory kept under git would otherwise swallow
 * every project on the machine).
 */
export async function mainRepositoryOfWorktree(
  cwd: string,
): Promise<string | null> {
  const start = await realFolderOf(cwd);
  const root = await gitRootOf(start);
  if (root === null) {
    return null;
  }
  const canonical = await canonicalRootOf(root);
  return canonical === root ? null : normalize(canonical);
}

/**
 * The branch a folder's git checkout or linked worktree has checked out, read
 * from its files alone — or null when that is the default branch, a detached
 * HEAD, or a folder in no repository.
 *
 * The default is the branch `origin/HEAD` names; without one, `main` and
 * `master` both count. Never throws.
 */
export async function checkedOutBranchOf(
  folder: string,
): Promise<string | null> {
  const root = await gitRootOf(await realFolderOf(folder));
  const head = root === null ? null : await headOf(root);
  return head === null || head.defaults.includes(head.branch)
    ? null
    : head.branch;
}

/** A checkout's root, and the branch it stands on. */
export interface CheckoutHead {
  root: string;
  repository: boolean;
  /** Null on a detached HEAD, and in no repository. */
  branch: string | null;
}

/**
 * {@link checkoutStateOf}'s root and branch, read synchronously: a team call
 * names them as it is opened, and its launch must not wait for a read.
 */
export function checkoutHeadOf(folder: string): CheckoutHead {
  let start: string;
  try {
    start = nfc(realpathSync(folder));
  } catch {
    start = nfc(resolve(folder));
  }
  for (let dir = start; ; dir = dirname(dir)) {
    const dotGit = join(dir, '.git');
    const entry = statOrNull(dotGit);
    if (entry?.isDirectory() === true || entry?.isFile() === true) {
      const gitdir = entry.isDirectory()
        ? dotGit
        : gitdirNamed(dir, readPlainFileSync(dotGit));
      const head =
        gitdir === null ? null : readPlainFileSync(join(gitdir, 'HEAD'));
      return {
        root: dir,
        repository: true,
        branch: BRANCH_REF.exec(head ?? '')?.[1] ?? null,
      };
    }
    if (dirname(dir) === dir) {
      return { root: start, repository: false, branch: null };
    }
  }
}

/** Branches an agent never commits to unasked, beside the one `origin/HEAD` names. */
export const MAIN_BRANCH_NAMES = ['main', 'master', 'develop'] as const;

/** One checkout as it stands: a repository's root or a worktree's, or a folder in no repository. */
export interface CheckoutState {
  root: string;
  repository: boolean;
  /** Whether main cuts a card's worktree from this folder; false only for an existing folder in no repository, a bare one counted. */
  cutsWorktrees: boolean;
  /** Null on a detached HEAD, and in no repository. */
  branch: string | null;
  mainBranch: boolean;
}

/** The checkout `folder` is in, read from its files alone. Never throws. */
export async function checkoutStateOf(folder: string): Promise<CheckoutState> {
  const start = await realFolderOf(folder);
  const root = await gitRootOf(start);
  if (root === null) {
    return {
      root: start,
      repository: false,
      cutsWorktrees:
        !(await isDirectory(start)) || (await isInBareRepository(start)),
      branch: null,
      mainBranch: false,
    };
  }
  const head = await headOf(root);
  return {
    root,
    repository: true,
    cutsWorktrees: true,
    branch: head?.branch ?? null,
    mainBranch:
      head !== null &&
      [...head.defaults, ...MAIN_BRANCH_NAMES].includes(head.branch),
  };
}

/**
 * TWIN: `isInRepository` in `apps/ui/src/main/worktree-service.ts`, which
 * counts a bare repository when it cuts a card's worktree.
 */
async function isInBareRepository(start: string): Promise<boolean> {
  for (let dir = start; ; dir = dirname(dir)) {
    const entries = await Promise.all(
      ['HEAD', 'objects', 'refs'].map((name) =>
        stat(join(dir, name)).catch(() => null),
      ),
    );
    if (entries.every((entry) => entry !== null)) {
      return true;
    }
    if (dirname(dir) === dir) {
      return false;
    }
  }
}

async function isDirectory(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isDirectory() ?? false;
}

/** The branch a git root has checked out and the repository's default ones, or null on a detached HEAD. */
async function headOf(
  root: string,
): Promise<{ branch: string; defaults: readonly string[] } | null> {
  const dirs = await gitDirsOf(root);
  if (dirs === null) {
    return null;
  }
  const head = await readPlainFile(join(dirs.gitdir, 'HEAD'));
  const branch = BRANCH_REF.exec(head ?? '')?.[1];
  return branch === undefined
    ? null
    : { branch, defaults: await defaultBranchesOf(dirs.commondir) };
}

/**
 * The gitdir of a git root and the common dir that holds its shared refs: the
 * `.git` folder itself, or for a `.git` FILE naming a gitdir, that gitdir and
 * the `commondir` it points at. Null for any other `.git`.
 */
async function gitDirsOf(
  root: string,
): Promise<{ gitdir: string; commondir: string } | null> {
  const dotGit = join(root, '.git');
  const entry = await stat(dotGit).catch(() => null);
  if (entry?.isDirectory() === true) {
    return { gitdir: dotGit, commondir: dotGit };
  }
  const gitdir = gitdirNamed(root, await readPlainFile(dotGit));
  if (gitdir === null) {
    return null;
  }
  const commonValue = await readPlainFile(join(gitdir, 'commondir'));
  return {
    gitdir,
    commondir: commonValue === null ? gitdir : resolve(gitdir, commonValue),
  };
}

// `s`: git accepts a line or paragraph separator in a branch name.
const BRANCH_REF = /^ref: refs\/heads\/(.+)$/su;

/** The gitdir a `.git` FILE at `root` names, or null for any other content. */
function gitdirNamed(root: string, pointer: string | null): string | null {
  return pointer === null || !pointer.startsWith('gitdir:')
    ? null
    : resolve(root, pointer.slice('gitdir:'.length).trim());
}

function statOrNull(path: string): ReturnType<typeof statSync> | null {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

/** {@link readPlainFile}, read synchronously. */
function readPlainFileSync(path: string): string | null {
  try {
    if (!lstatSync(path).isFile()) {
      return null;
    }
    const value = readFileSync(path, 'utf8').trim();
    return value === '' ? null : value;
  } catch {
    return null;
  }
}

/** The branch `origin/HEAD` names in the common dir, else `main` and `master`. */
async function defaultBranchesOf(
  commondir: string,
): Promise<readonly string[]> {
  const remoteHead = await readPlainFile(
    join(commondir, 'refs', 'remotes', 'origin', 'HEAD'),
  );
  const named = /^ref: refs\/remotes\/origin\/(.+)$/u.exec(
    remoteHead ?? '',
  )?.[1];
  return named === undefined ? ['main', 'master'] : [named];
}

/** The folder's real path, NFC-normalized; its own path when it cannot be resolved. */
export async function realFolderOf(folder: string): Promise<string> {
  return nfc(resolve(await realpath(folder).catch(() => folder)));
}

/** Every path is keyed NFC-normalized, as claude keys its own. */
function nfc(path: string): string {
  return path.normalize('NFC');
}

/**
 * The nearest folder at or above `start` holding a `.git` entry, or null.
 *
 * The filesystem root is checked too.
 */
async function gitRootOf(start: string): Promise<string | null> {
  let dir = start;
  for (;;) {
    if (await isGitEntry(join(dir, '.git'))) {
      return nfc(dir);
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
}

/** A `.git` that is a directory or a file — through a symlink too. */
async function isGitEntry(path: string): Promise<boolean> {
  try {
    const entry = await lstat(path);
    const real = entry.isSymbolicLink() ? await stat(path) : entry;
    return real.isDirectory() || real.isFile();
  } catch {
    return false;
  }
}

/**
 * The repository a git root belongs to: `root` itself, unless its `.git` is a
 * worktree pointer that checks out, in which case the main repository.
 */
async function canonicalRootOf(root: string): Promise<string> {
  let pointer: string;
  try {
    // A `.git` DIRECTORY throws EISDIR here, and that is the ordinary case:
    // the root is a repository of its own.
    pointer = (await readFile(join(root, '.git'), 'utf8')).trim();
  } catch {
    return root;
  }
  if (!pointer.startsWith('gitdir:')) {
    return root;
  }
  const gitdir = resolve(root, pointer.slice('gitdir:'.length).trim());
  const commondirValue = await readPlainFile(join(gitdir, 'commondir'));
  if (commondirValue === null) {
    // A submodule's gitdir has no `commondir`: it is a repository of its own,
    // keyed where it is checked out.
    return root;
  }
  const commonDir = resolve(gitdir, commondirValue);
  // The gitdir must be one of the common dir's own worktrees…
  if (resolve(dirname(gitdir)) !== join(commonDir, 'worktrees')) {
    return root;
  }
  // …and must point BACK at this root, or it is somebody else's worktree entry.
  const backValue = await readPlainFile(join(gitdir, 'gitdir'));
  if (backValue === null) {
    return root;
  }
  const back = await realpath(resolve(gitdir, backValue)).catch(() => null);
  const own = await realpath(root).catch(() => null);
  if (back === null || own === null || back !== join(own, '.git')) {
    return root;
  }
  if (basename(commonDir) !== '.git') {
    // A BARE repository's worktree: keyed by the bare repository itself,
    // unless that directory is somehow a checkout of its own.
    return (await isGitEntry(join(commonDir, '.git'))) ? root : nfc(commonDir);
  }
  return nfc(dirname(commonDir));
}

/**
 * The trimmed contents of a REGULAR file, or null — a symlink or anything
 * else is refused.
 */
async function readPlainFile(path: string): Promise<string | null> {
  try {
    if (!(await lstat(path)).isFile()) {
      return null;
    }
    const value = (await readFile(path, 'utf8')).trim();
    return value === '' ? null : value;
  } catch {
    return null;
  }
}
