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
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import {
  gitReadEnv,
  IGNORE_SUBMODULE_WORKTREES,
  READ_CONFIG,
  readSafeConfig,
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

/** What the copy of the index is written under: nothing of it may reach the repository. */
const STAMP_CONFIG: readonly string[] = [
  '-c',
  'core.splitIndex=false',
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

class Unidentified extends Error {
  constructor(readonly note: NonNullable<CodeStampReading['note']>) {
    super(note);
  }
}

interface Repository {
  root: string;
  git: (args: readonly string[], env?: NodeJS.ProcessEnv) => Promise<string>;
}

/**
 * Which code is in a folder's repository right now, uncommitted and new files
 * included, ignored ones not.
 *
 * The files are added to a COPY of the index, their objects written to a
 * temporary folder, so the repository's own index, objects and refs never
 * change. It runs under the read config, so no filter, hook or monitor the
 * repository names is run; a submodule is left out by its path, since git would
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
  ): Promise<string> => {
    const timeout = deadline - Date.now();
    if (timeout <= 0) {
      throw new Unidentified('timed_out');
    }
    try {
      const { stdout } = await execFileAsync('git', [...config, ...args], {
        cwd,
        env: { ...gitReadEnv(), GIT_OPTIONAL_LOCKS: '0', ...env },
        timeout,
        killSignal: 'SIGKILL',
        maxBuffer: 64 * 1024 * 1024,
      });
      return stdout;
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
  const safe = await readSafeConfig(root, Math.max(1, deadline - Date.now()));
  if (safe === null) {
    throw new Unidentified('failed');
  }
  const config = [...safe, ...STAMP_CONFIG];
  return { root, git: (args, env) => run(config, root, args, env) };
}

async function stampOf(
  { root, git }: Repository,
  temp: string,
  touchedSince: number | undefined,
  limits: CodeStampLimits,
): Promise<CodeStampReading> {
  const line = async (args: readonly string[]): Promise<string | null> =>
    git(args).then(
      (out) => out.trim(),
      (error: unknown) => {
        if (error instanceof Unidentified) {
          throw error;
        }
        return null;
      },
    );
  const [head, branch, gitDir, objects] = await Promise.all([
    line(['rev-parse', '--verify', '--quiet', 'HEAD']),
    line(['symbolic-ref', '--short', '--quiet', 'HEAD']),
    line(['rev-parse', '--absolute-git-dir']),
    line(['rev-parse', '--path-format=absolute', '--git-path', 'objects']),
  ]);
  if (gitDir === null || objects === null) {
    throw new Unidentified('failed');
  }
  const index = join(temp, 'index');
  await copyFile(join(gitDir, 'index'), index).catch((error: unknown) => {
    if (!isMissing(error)) {
      throw error;
    }
  });
  const ownObjects = join(temp, 'objects');
  await mkdir(ownObjects);
  const env: NodeJS.ProcessEnv = {
    GIT_INDEX_FILE: index,
    GIT_OBJECT_DIRECTORY: ownObjects,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: alternate(objects),
  };

  const nested = await nestedRepositories(git, env, root);
  const left = new Set([...nested.commits.keys(), ...nested.ownWorktrees]);
  await holdUntrackedSize(root, nested.untracked, limits.maxUntrackedBytes);

  const changed = (
    await git(
      [
        'status',
        '--porcelain',
        '-z',
        '--no-renames',
        '--untracked-files=all',
        IGNORE_SUBMODULE_WORKTREES,
      ],
      env,
    )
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
  await git(
    [
      'add',
      '--all',
      `--pathspec-from-file=${pathspecs}`,
      '--pathspec-file-nul',
    ],
    env,
  );
  // An object a partial clone has not fetched is no reason to fail: its id is in the index.
  const tree = (await git(['write-tree', '--missing-ok'], env)).trim();
  if (!FULL_ID.test(tree)) {
    throw new Unidentified('failed');
  }
  return {
    stamp: {
      root,
      sha: head !== null && FULL_ID.test(head) ? head : null,
      tree: withNested(tree, nested.commits),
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

/** The tree alone, or with the commit of every repository nested in it. */
function withNested(
  tree: string,
  commits: ReadonlyMap<string, string>,
): string {
  if (commits.size === 0) {
    return tree;
  }
  const hash = createHash('sha256');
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
  git: Repository['git'],
  env: NodeJS.ProcessEnv,
  root: string,
): Promise<{
  commits: Map<string, string>;
  ownWorktrees: Set<string>;
  untracked: string[];
}> {
  const [staged, others] = await Promise.all([
    git(['ls-files', '-z', '--stage'], env),
    git(['ls-files', '-z', '--others', '--exclude-standard'], env),
  ]);
  const commits = new Map<string, string>();
  for (const entry of staged.split('\0')) {
    const recorded = /^160000 ([0-9a-f]+) \d\t([\s\S]+)$/.exec(entry);
    if (recorded !== null) {
      const path = recorded[2]!;
      commits.set(path, (await commitOf(git, root, path)) ?? recorded[1]!);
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
      (await readWorktreeEntries((args) => git(args).catch(() => null))) ?? [];
    const own = new Set(
      await Promise.all(
        entries.map((entry) => realpath(entry.path).catch(() => entry.path)),
      ),
    );
    for (const folder of folders) {
      if (own.has(join(root, folder))) {
        ownWorktrees.add(folder);
      } else {
        commits.set(folder, (await commitOf(git, root, folder)) ?? '');
      }
    }
  }
  const inside = [...commits.keys(), ...ownWorktrees].map(
    (path) => `${path}/`,
  );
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
  git: Repository['git'],
  root: string,
  path: string,
): Promise<string | null> {
  // Without a `.git` of its own git would answer for the repository around it.
  if (!(await holdsGit(join(root, path)))) {
    return null;
  }
  const commit = await git([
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
