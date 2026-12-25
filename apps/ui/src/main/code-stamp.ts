import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import {
  gitReadEnv,
  IGNORE_SUBMODULE_WORKTREES,
  READ_CONFIG,
} from './git-safe-config';
import { readWorktreeEntries } from './worktree-list';

const execFileAsync = promisify(execFile);

/** The code a folder holds, by content: a commit of the same files keeps `tree`. */
export interface CodeStamp {
  root: string;
  sha: string | null;
  tree: string;
  branch: string | null;
  dirty: boolean;
}

/**
 * The answer to the daemon's `codeStamp` request, sent as JSON text.
 *
 * TWIN PARSER: `CodeStampReadingSchema` in
 * `apps/daemon/src/v1/agents/chat.types.ts` reads it.
 */
export interface CodeStampReading {
  stamp: CodeStamp | null;
  note: 'no_repository' | 'too_large' | 'timed_out' | 'failed' | null;
  /** Files git shows changed that were written after `touchedSince`, five at most. */
  touched: string[];
}

export interface CodeStampLimits {
  timeoutMs: number;
  /** Untracked files are hashed whole, so past this many bytes the code is not identified. */
  maxUntrackedBytes: number;
}

const LIMITS: CodeStampLimits = {
  timeoutMs: 15_000,
  maxUntrackedBytes: 200 * 1024 * 1024,
};

const TOUCHED_MAX = 5;
const TEMP_PREFIX = 'geniro-code-stamp-';
/** A reading ends within seconds, so an older folder was left by a launch that died. */
const LEFTOVER_AGE_MS = 60 * 60_000;

/**
 * What the repository says of how its files are read. None of them names a
 * program, and nothing else of its config is taken.
 */
const READING_KEYS =
  '^core\\.(autocrlf|eol|filemode|ignorecase|precomposeunicode|symlinks|trustctime|checkstat|excludesfile|attributesfile|bigfilethreshold)$';

/** What the copy of the index is written under: nothing of it may reach the repository. */
const STAMP_CONFIG: readonly string[] = [
  '-c',
  'core.splitIndex=false',
  '-c',
  'index.sparse=false',
  '-c',
  // A sparse checkout's own rules would keep a file outside them from being read.
  'core.sparseCheckout=false',
  '-c',
  'core.untrackedCache=false',
  '-c',
  'core.safecrlf=false',
  '-c',
  'gc.auto=0',
  '-c',
  'advice.addEmbeddedRepo=false',
];

const FULL_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/**
 * The only names of git's own taken from the app's environment: where the
 * user's config is, and what `gitReadEnv` sets. Any other could send a reading
 * to another repository's index, objects or config.
 */
const KEPT_GIT_ENV = new Set([
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_SYSTEM',
  'GIT_CONFIG_NOSYSTEM',
  'GIT_NO_LAZY_FETCH',
  'GIT_ALLOW_PROTOCOL',
]);

class Unidentified extends Error {
  constructor(readonly note: NonNullable<CodeStampReading['note']>) {
    super(note);
  }
}

type Git = (
  args: readonly string[],
  /** What it reads on its standard input. */
  input?: string,
) => Promise<string>;

interface Repository {
  root: string;
  /** Under the repository's own config, so only for what names refs, paths and settings: such a read runs no program. */
  names: Git;
  /** Under a git folder of our own: `config` is what git is told beside it. */
  in: (
    gitDir: string,
    config: readonly string[],
    env: NodeJS.ProcessEnv,
  ) => Git;
}

/**
 * Which code is in a folder's repository right now, uncommitted and new files
 * included, ignored ones not.
 *
 * The files are read in a git folder of our own, made for the reading, with a
 * COPY of the index: the repository's index, objects and refs never change, and
 * its config is not there to name a filter, hook or monitor, also when it is
 * written while the reading goes on. What the index only claims of a file —
 * that it is unchanged, or left out of the checkout — is not taken: a file that
 * is there is read. A submodule is left out by its path, since git would
 * otherwise start a `status` inside it under the submodule's own config, and
 * only its commit counts. Any other repository nested in the folder counts by
 * its commit too, and the repository's own worktrees not at all.
 */
export async function readCodeStamp(
  folder: string,
  touchedSince?: number,
  limits: CodeStampLimits = LIMITS,
): Promise<CodeStampReading> {
  const deadline = Date.now() + limits.timeoutMs;
  let temp: string | null = null;
  try {
    const repository = await openRepository(folder, deadline);
    temp = await mkdtemp(join(tmpdir(), TEMP_PREFIX));
    return await stampOf(repository, temp, touchedSince, limits);
  } catch (error) {
    return {
      stamp: null,
      note: error instanceof Unidentified ? error.note : 'failed',
      touched: [],
    };
  } finally {
    if (temp !== null) {
      await rm(temp, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

/** Remove what a launch that died in the middle of a reading left in the temporary folder. */
export async function sweepCodeStampLeftovers(
  now: number = Date.now(),
): Promise<void> {
  const base = tmpdir();
  const names = await readdir(base).catch((): string[] => []);
  for (const name of names.filter((entry) => entry.startsWith(TEMP_PREFIX))) {
    const path = join(base, name);
    const made = await lstat(path).catch(() => null);
    if (made?.isDirectory() === true && now - made.mtimeMs > LEFTOVER_AGE_MS) {
      await rm(path, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

async function openRepository(
  folder: string,
  deadline: number,
): Promise<Repository> {
  const run = async (
    config: readonly string[],
    cwd: string,
    args: readonly string[],
    env: NodeJS.ProcessEnv = {},
    input = '',
  ): Promise<string> => {
    const timeout = deadline - Date.now();
    if (timeout <= 0) {
      throw new Unidentified('timed_out');
    }
    try {
      const running = execFileAsync('git', [...config, ...args], {
        cwd,
        env: { ...cleanGitEnv(), GIT_OPTIONAL_LOCKS: '0', ...env },
        timeout,
        killSignal: 'SIGKILL',
        maxBuffer: 64 * 1024 * 1024,
      });
      // A git that ended before it read all of it says so by its exit.
      running.child.stdin?.on('error', () => undefined);
      running.child.stdin?.end(input);
      return (await running).stdout;
    } catch (error) {
      if (Date.now() >= deadline) {
        throw new Unidentified('timed_out');
      }
      throw error;
    }
  };
  const top = await run(READ_CONFIG, folder, [
    'rev-parse',
    '--show-toplevel',
  ]).catch((error: unknown) => {
    throw error instanceof Unidentified
      ? error
      : new Unidentified('no_repository');
  });
  const root = await realpath(top.replace(/\n$/, ''));
  return {
    root,
    names: (args, input) => run(READ_CONFIG, root, args, {}, input),
    in: (gitDir, config, env) => (args, input) =>
      run(
        [...READ_CONFIG, ...config, ...STAMP_CONFIG],
        root,
        args,
        {
          ...env,
          GIT_DIR: gitDir,
          GIT_COMMON_DIR: gitDir,
          GIT_INDEX_FILE: join(gitDir, 'index'),
          GIT_OBJECT_DIRECTORY: join(gitDir, 'objects'),
          GIT_WORK_TREE: root,
        },
        input,
      ),
  };
}

function cleanGitEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(gitReadEnv()).filter(
      ([name]) => !name.startsWith('GIT_') || KEPT_GIT_ENV.has(name),
    ),
  );
}

async function stampOf(
  repository: Repository,
  temp: string,
  touchedSince: number | undefined,
  limits: CodeStampLimits,
): Promise<CodeStampReading> {
  const { root, names } = repository;
  const line = async (args: readonly string[]): Promise<string | null> =>
    names(args).then(
      (out) => out.trim(),
      (error: unknown) => {
        if (error instanceof Unidentified) {
          throw error;
        }
        return null;
      },
    );
  const [head, branch, gitDir, commonDir, objects, format, reading] =
    await Promise.all([
      line(['rev-parse', '--verify', '--quiet', 'HEAD']),
      line(['symbolic-ref', '--short', '--quiet', 'HEAD']),
      line(['rev-parse', '--absolute-git-dir']),
      line(['rev-parse', '--path-format=absolute', '--git-common-dir']),
      line(['rev-parse', '--path-format=absolute', '--git-path', 'objects']),
      line(['rev-parse', '--show-object-format']),
      line(['config', '-z', '--get-regexp', READING_KEYS]),
    ]);
  if (
    gitDir === null ||
    commonDir === null ||
    objects === null ||
    format === null
  ) {
    throw new Unidentified('failed');
  }
  const own = await ownGitDir(temp, { head, commonDir, format });
  const git = repository.in(
    own,
    (reading ?? '')
      .split('\0')
      .filter((entry) => entry !== '')
      .flatMap((entry) => ['-c', entry.replace('\n', '=')]),
    { GIT_ALTERNATE_OBJECT_DIRECTORIES: alternate(objects) },
  );
  await copyIndex(git, gitDir, own);

  const staged = (await git(['ls-files', '-v', '-z', '--stage'])).split('\0');
  const absent = await readEveryFile(git, staged);
  const nested = await nestedRepositories(repository, git, staged);
  const left = new Set([...nested.commits.keys(), ...nested.ownWorktrees]);
  await holdUntrackedSize(root, nested.untracked, limits.maxUntrackedBytes);

  const changed = (
    await git([
      'status',
      '--porcelain',
      '-z',
      '--no-renames',
      '--untracked-files=all',
      IGNORE_SUBMODULE_WORKTREES,
    ])
  )
    .split('\0')
    .filter((entry) => entry.length > 3)
    .map((entry) => entry.slice(3).replace(/\/$/, ''))
    .filter((path) => !nested.ownWorktrees.has(path));

  const pathspecs = join(temp, 'pathspecs');
  await writeFile(
    pathspecs,
    [
      ':(top)',
      ...[...left].map((path) => `:(top,exclude,literal)${path}`),
    ].join('\0'),
  );
  await git([
    'add',
    '--all',
    `--pathspec-from-file=${pathspecs}`,
    '--pathspec-file-nul',
  ]);
  // An object a partial clone has not fetched is no reason to fail: its id is in the index.
  const tree = (await git(['write-tree', '--missing-ok'])).trim();
  if (!FULL_ID.test(tree)) {
    throw new Unidentified('failed');
  }
  return {
    stamp: {
      root,
      sha: head !== null && FULL_ID.test(head) ? head : null,
      tree: codeId(tree, nested.commits, absent),
      branch: branch === null || branch === '' ? null : branch,
      dirty: changed.length > 0,
    },
    note: null,
    touched:
      touchedSince === undefined
        ? []
        : await writtenSince(root, changed, touchedSince),
  };
}

/** A git folder of our own at the repository's commit, holding its private lists of ignored files and attributes. */
async function ownGitDir(
  temp: string,
  {
    head,
    commonDir,
    format,
  }: { head: string | null; commonDir: string; format: string },
): Promise<string> {
  const own = join(temp, 'git');
  await Promise.all(
    ['objects', 'refs', 'info'].map((name) =>
      mkdir(join(own, name), { recursive: true }),
    ),
  );
  await Promise.all([
    writeFile(join(own, 'HEAD'), `${head ?? 'ref: refs/heads/main'}\n`),
    writeFile(
      join(own, 'config'),
      format === 'sha1'
        ? '[core]\n\trepositoryformatversion = 0\n'
        : `[core]\n\trepositoryformatversion = 1\n[extensions]\n\tobjectformat = ${format}\n`,
    ),
    ...['exclude', 'attributes'].map((name) =>
      copyFile(join(commonDir, 'info', name), join(own, 'info', name)).catch(
        (error: unknown) => {
          if (!isMissing(error)) {
            throw error;
          }
        },
      ),
    ),
  ]);
  return own;
}

/**
 * The repository's index in our git folder, which git may rewrite there, with
 * all its entries in it. A split index keeps most of them in a file git dates
 * anew whenever it is read, so it is joined from copies.
 */
async function copyIndex(git: Git, gitDir: string, own: string): Promise<void> {
  const index = join(own, 'index');
  const made = await stat(join(gitDir, 'index')).catch((error: unknown) => {
    if (!isMissing(error)) {
      throw error;
    }
    return null;
  });
  if (made === null) {
    return;
  }
  await copyFile(join(gitDir, 'index'), index);
  // git rereads a file written in the same second as the index, or after it: a
  // copy dated now would hide such an edit.
  const seconds = Math.floor(made.mtimeMs / 1000);
  await utimes(index, seconds, seconds);
  const shared = (await readdir(gitDir)).filter((name) =>
    name.startsWith('sharedindex.'),
  );
  if (shared.length > 0) {
    await Promise.all(
      shared.map((name) => copyFile(join(gitDir, name), join(own, name))),
    );
    await git(['update-index', '--force-write-index']);
  }
}

/**
 * Have git read every file that is there, also one the index asks it to take
 * for unchanged or for left out of the checkout (`ls-files -v`: a lower-case
 * tag, and `S`). Answers the left out ones that are indeed not there.
 */
async function readEveryFile(
  git: Git,
  staged: readonly string[],
): Promise<string[]> {
  const marked = (tag: RegExp): string[] =>
    staged
      .filter((entry) => tag.test(entry))
      .map((entry) => entry.slice(entry.indexOf('\t') + 1));
  const mark = async (
    flag: string,
    paths: readonly string[],
  ): Promise<void> => {
    if (paths.length > 0) {
      await git(
        ['update-index', flag, '-z', '--stdin'],
        `${paths.join('\0')}\0`,
      );
    }
  };
  await mark('--no-assume-unchanged', marked(/^[a-z] /));
  const leftOut = marked(/^s /i);
  if (leftOut.length === 0) {
    return [];
  }
  await mark('--no-skip-worktree', leftOut);
  const gone = new Set(
    (await git(['ls-files', '-z', '--deleted'])).split('\0'),
  );
  const absent = leftOut.filter((path) => gone.has(path));
  await mark('--skip-worktree', absent);
  return absent;
}

/** The tree alone, or with the commit of every repository nested in it and the files left out of the checkout. */
function codeId(
  tree: string,
  commits: ReadonlyMap<string, string>,
  absent: readonly string[],
): string {
  if (commits.size === 0 && absent.length === 0) {
    return tree;
  }
  const hash = createHash('sha256');
  for (const path of [...absent].sort()) {
    hash.update(`absent\0${path}\0`);
  }
  for (const path of [...commits.keys()].sort()) {
    hash.update(`${path}\0${commits.get(path)}\0`);
  }
  return `${tree}+${hash.digest('hex')}`;
}

/**
 * The repositories inside this one, by path from its root: the submodules the
 * index records and the untracked folders with a `.git` of their own, each with
 * its commit, and this repository's own worktrees apart.
 */
async function nestedRepositories(
  { root, names }: Repository,
  git: Git,
  staged: readonly string[],
): Promise<{
  commits: Map<string, string>;
  ownWorktrees: Set<string>;
  untracked: string[];
}> {
  const others = await git([
    'ls-files',
    '-z',
    '--others',
    '--exclude-standard',
  ]);
  const commits = new Map<string, string>();
  for (const entry of staged) {
    const recorded = /^\S 160000 ([0-9a-f]+) \d\t([\s\S]+)$/.exec(entry);
    if (recorded !== null) {
      const path = recorded[2]!;
      commits.set(path, (await commitOf(names, root, path)) ?? recorded[1]!);
    }
  }
  const untracked = others.split('\0').filter((path) => path !== '');
  const folders = new Set<string>();
  const seen = new Map<string, boolean>();
  for (const path of untracked) {
    const parts = path.replace(/\/$/, '').split('/');
    const depth = path.endsWith('/') ? parts.length : parts.length - 1;
    for (let at = 1; at <= depth; at += 1) {
      const folder = parts.slice(0, at).join('/');
      if (!seen.has(folder)) {
        seen.set(folder, await holdsGit(join(root, folder)));
      }
      if (seen.get(folder) === true) {
        folders.add(folder);
        break;
      }
    }
  }
  const ownWorktrees = new Set<string>();
  if (folders.size > 0) {
    const entries =
      (await readWorktreeEntries((args) => names(args).catch(() => null))) ??
      [];
    const own = new Set(
      await Promise.all(
        entries.map((entry) => realpath(entry.path).catch(() => entry.path)),
      ),
    );
    for (const folder of folders) {
      if (own.has(join(root, folder))) {
        ownWorktrees.add(folder);
      } else {
        commits.set(folder, (await commitOf(names, root, folder)) ?? '');
      }
    }
  }
  const inside = [...commits.keys(), ...ownWorktrees].map((path) => `${path}/`);
  return {
    commits,
    ownWorktrees,
    untracked: untracked.filter(
      (path) => !inside.some((folder) => `${path}/`.startsWith(folder)),
    ),
  };
}

/** A nested repository's commit; null when it has none or is not checked out. */
async function commitOf(
  names: Git,
  root: string,
  path: string,
): Promise<string | null> {
  // Without a `.git` of its own git would answer for the repository around it.
  if (!(await holdsGit(join(root, path)))) {
    return null;
  }
  const commit = await names([
    '-C',
    join(root, path),
    'rev-parse',
    '--verify',
    '--quiet',
    'HEAD',
  ]).catch((error: unknown) => {
    if (error instanceof Unidentified) {
      throw error;
    }
    return '';
  });
  return FULL_ID.test(commit.trim()) ? commit.trim() : null;
}

async function holdsGit(folder: string): Promise<boolean> {
  return lstat(join(folder, '.git')).then(
    () => true,
    () => false,
  );
}

async function holdUntrackedSize(
  root: string,
  paths: readonly string[],
  max: number,
): Promise<void> {
  let bytes = 0;
  for (const path of paths) {
    const file = await lstat(join(root, path)).catch(() => null);
    bytes += file?.isFile() === true ? file.size : 0;
    if (bytes > max) {
      throw new Unidentified('too_large');
    }
  }
}

async function writtenSince(
  root: string,
  paths: readonly string[],
  since: number,
): Promise<string[]> {
  const written: string[] = [];
  for (const path of paths) {
    const file = await stat(join(root, path)).catch(() => null);
    if (file !== null && file.mtimeMs >= since) {
      written.push(path);
      if (written.length === TOUCHED_MAX) {
        break;
      }
    }
  }
  return written;
}

/** One entry of a `:`-separated list of folders, quoted when it holds the separator. */
function alternate(path: string): string {
  return /[:"]/.test(path)
    ? `"${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    : path;
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}
