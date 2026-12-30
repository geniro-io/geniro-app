import { execFile, spawn } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

import type {
  ChangesBaseUnreachable,
  ChangesPullRequest,
  ChangesTotals,
  ChangeText,
  ChangeTextRequest,
  GitChange,
  GitChanges,
  GitUpstreamBase,
} from '../shared/contracts';
import { GITHUB_HOST } from '../shared/pull-request-ref';
import { textHash } from '../shared/text-hash';
import { createLimit, mapLimited } from './concurrency-limit';
import {
  boundedDiff,
  type ChangeEntry,
  type DiffFigures,
  parseChangeList,
  parseRawDiff,
  PatchFigures,
} from './git-patch';
import {
  gitReadEnv,
  IGNORE_SUBMODULE_WORKTREES,
  readSafeConfig,
} from './git-safe-config';
import { readWorktreeEntries, type WorktreeEntry } from './worktree-list';

const execFileAsync = promisify(execFile);

/**
 * Its own budget, and that is why this is not `git-info.ts`.
 *
 * That module reads local refs for a chip the composer draws on every folder
 * change, so it is tuned to never make the user wait; a diff against a commit
 * from days ago walks the whole tree and returns text rather than a word. The
 * same split `pull-requests.ts` already documents for the opposite reason — a
 * network client on a longer leash.
 */
const DIFF_TIMEOUT_MS = 20_000;

/** How much one command that is not a whole patch may return. */
const DIFF_MAX_BYTES = 8 * 1024 * 1024;

/** How many files a host's pull request lists. */
export const MAX_CHANGES = 500;

/** How many files a folder lists: past it the figures are a floor. */
export const MAX_FOLDER_CHANGES = 5_000;

/**
 * How many NEW files are told apart by their contents, each at the cost of its
 * own git call; the rest by their size and time.
 */
const MAX_UNTRACKED_HASHED = 25;

/**
 * Config this view adds to `git-safe-config.ts`'s {@link readSafeConfig} —
 * which refuses the two keys that name a PROGRAM git would run on a read
 * (`core.fsmonitor`, and every filter driver the repository defines) and turns
 * `core.quotePath` off. That last one matters more here than anywhere: this
 * code feeds a path from one git command as an ARGUMENT to another, where the
 * escaped form names no file.
 *
 * The OTHER two command-running keys — `diff.external` and a `textconv` driver —
 * are refused by {@link SAFE_DIFF} instead, and the difference is not stylistic:
 * `-c diff.external=` does not disable an external diff, it sets one to the
 * empty command, and git then dies with `cannot run : No such file or directory`
 * on every file. Measured.
 */
const VIEW_CONFIG = [
  // `diff.relative` is a travelling key that silently undoes the path
  // agreement below: set, `diff` reports paths relative to the CWD and covers
  // only its subtree, while `ls-files --full-name :/` beside it stays
  // repo-relative and whole-repo. Measured in this checkout from `apps/ui`:
  // 38 changed files reported against 68 without it — thirty gone, and the
  // survivors carrying a different path base from the untracked rows.
  '-c',
  'diff.relative=false',
];

/**
 * The flags that make `diff` produce a plain diff rather than run the repository's
 * chosen program — a `diff.external` command in place of the diff, or a
 * `textconv` filter over each blob — or colour it under `color.ui=always`.
 *
 * Verified against a repo configured with `diff.external = /bin/false`: with
 * these the diff is produced normally.
 */
const SAFE_DIFF = ['--no-ext-diff', '--no-textconv', '--no-color'];

/** git's exit status for "the inputs differ" — an outcome, not a failure. */
const EXIT_DIFFERENT = 1;

/** One git command, tolerating the exit status `diff` uses to mean "differs". */
export async function git(
  dir: string,
  args: string[],
  config: readonly string[],
  tolerateDifferent = false,
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', [...config, ...args], {
      cwd: dir,
      env: gitReadEnv(),
      timeout: DIFF_TIMEOUT_MS,
      maxBuffer: DIFF_MAX_BYTES,
    });
    return stdout;
  } catch (error) {
    // `git diff --no-index` exits 1 when the inputs DIFFER, which is the
    // ordinary outcome for the caller that asks — and the output we want is on
    // the error. ONLY that status: 128 is a genuine git failure (a bad object, a
    // missing file) whose partial stdout would be read here as a real answer.
    if (
      tolerateDifferent &&
      error instanceof Error &&
      'code' in error &&
      (error as { code?: unknown }).code === EXIT_DIFFERENT
    ) {
      const stdout = (error as { stdout?: unknown }).stdout;
      if (typeof stdout === 'string') {
        return stdout;
      }
    }
    return null;
  }
}

/**
 * The exit status of one git command, or null when there is none to read: it timed out, could
 * not be spawned, or was killed. For the two questions below whose ANSWER is the status, where
 * reading every failure as "no" would act on a git error as though it were a fact.
 */
async function gitExitCode(
  dir: string,
  args: string[],
  config: readonly string[],
): Promise<number | null> {
  try {
    await execFileAsync('git', [...config, ...args], {
      cwd: dir,
      env: gitReadEnv(),
      timeout: DIFF_TIMEOUT_MS,
      maxBuffer: DIFF_MAX_BYTES,
    });
    return 0;
  } catch (error) {
    const code =
      error instanceof Error && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;
    return typeof code === 'number' ? code : null;
  }
}

/**
 * git's exit status for "no" from a command whose answer IS its status: `rev-parse --verify
 * --quiet` naming no such commit, `merge-base --is-ancestor` finding no ancestry. A failure
 * of git itself exits 128.
 */
const EXIT_NO = 1;

/**
 * The config every read of a folder's changes runs under, or why there is none: a repository
 * whose own filters cannot be neutralised is not read at all, since every diff would run them.
 * Shared by both readers, so a hardening of this step reaches both.
 */
export async function openRepository(
  dir: string,
): Promise<
  { config: readonly string[]; root: string } | 'unsafe' | 'not-repo'
> {
  const safe = await readSafeConfig(dir, DIFF_TIMEOUT_MS);
  if (safe === null) {
    return 'unsafe';
  }
  const config = [...safe, ...VIEW_CONFIG];
  // One process for both: whether this is a work tree, and its top level.
  const out = await git(
    dir,
    ['rev-parse', '--is-inside-work-tree', '--show-toplevel'],
    config,
  );
  // Split at the FIRST newline only: the top level is printed unquoted and may hold one.
  const cut = out?.indexOf('\n') ?? -1;
  const inside = out === null || cut === -1 ? out : out.slice(0, cut);
  const root =
    out === null || cut === -1 ? '' : out.slice(cut + 1).replace(/\n$/, '');
  if (inside !== 'true' || !root) {
    return 'not-repo';
  }
  return { config, root };
}

/**
 * The LINKED worktrees of the repository `dir` belongs to, other than `dir`'s
 * own, as git prints them — their resolved real path. Empty on any failure.
 *
 * These are only CANDIDATES for a thread's changes: a repository's worktrees
 * belong to every thread and session that ever made one, and which of them a
 * thread worked in is decided by its own transcript, not here. The main
 * checkout is never one: it is the user's own, and a thread working in a
 * worktree of its own touches it in passing (reading a file there, or simply
 * because the worktree is nested inside it), which would put the user's own
 * uncommitted work on that thread's chip.
 *
 * Nor is a worktree made before `createdAfterMs` (the thread's start), or one
 * of geniro's own task worktrees — the direct children of `tasksRoot`: a
 * thread that reads a file in another thread's or task's worktree has not
 * worked there. A worktree an agent nests INSIDE a task worktree is that
 * agent's, and stays. A tool that owns its worktrees records them at creation;
 * one an agent made with a plain `git worktree add` leaves no record, so being
 * made during the thread is what stands in for it. They come oldest first, so
 * the folder a branch was made in is the one its commits are counted in.
 */
export async function readLinkedWorktrees(
  dir: string,
  { createdAfterMs, tasksRoot }: WorktreeFilter = {},
): Promise<string[]> {
  const repository = await openRepository(dir);
  if (repository === 'unsafe' || repository === 'not-repo') {
    return [];
  }
  const entries = await readWorktreeEntries((args) =>
    git(dir, args, repository.config),
  );
  const listed = (entries ?? [])
    // git lists the main checkout first — or the bare repository, when the
    // worktrees hang off one.
    .slice(1)
    .filter(
      (entry) =>
        !entry.prunable &&
        entry.path !== repository.root &&
        (tasksRoot === undefined || dirname(entry.path) !== tasksRoot),
    )
    .map((entry) => entry.path);
  if (createdAfterMs === undefined) {
    return listed;
  }
  const made = await Promise.all(
    listed.map(async (path) => ({
      path,
      at: (await worktreeMadeAt(path)) ?? -1,
    })),
  );
  return made
    .filter(({ at }) => at >= createdAfterMs)
    .sort((a, b) => a.at - b.at)
    .map(({ path }) => path);
}

/** What narrows {@link readLinkedWorktrees} to one thread's candidates. */
export interface WorktreeFilter {
  createdAfterMs?: number;
  /** The resolved folder whose direct children are geniro's task worktrees. */
  tasksRoot?: string;
}

/**
 * When a linked worktree was made: the birth of its `.git` link file, which
 * `git worktree add` writes once (its mtime where the filesystem keeps no
 * birth time). Null when it cannot be read — a worktree removed between the
 * listing and this read.
 */
export async function worktreeMadeAt(path: string): Promise<number | null> {
  try {
    const link = await lstat(join(path, '.git'));
    return link.birthtimeMs > 0 ? link.birthtimeMs : link.mtimeMs;
  } catch {
    return null;
  }
}

/**
 * Where the checkout stands relative to `sha`: it still descends from it, it has moved off it
 * (a branch switched, a rebase), or the commit is not in the repository at all (a rewritten
 * history, a re-cloned folder). Null when git failed to answer, which is none of those and
 * must not be acted on as one.
 */
async function baseRelation(
  dir: string,
  sha: string,
  config: readonly string[],
): Promise<'descends' | 'diverged' | 'missing' | null> {
  const known = await gitExitCode(
    dir,
    ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`],
    config,
  );
  if (known === EXIT_NO) {
    return 'missing';
  }
  if (known !== 0) {
    return null;
  }
  const ancestor = await gitExitCode(
    dir,
    ['merge-base', '--is-ancestor', sha, 'HEAD'],
    config,
  );
  if (ancestor === 0) {
    return 'descends';
  }
  return ancestor === EXIT_NO ? 'diverged' : null;
}

/** git's own status letters, in the words the view shows. */
function statusOf(letter: string): GitChange['status'] {
  switch (letter[0]) {
    case 'A':
      return 'added';
    case 'D':
      return 'deleted';
    case 'R':
      return 'renamed';
    case 'C':
      return 'copied';
    default:
      return 'modified';
  }
}

/** The full sha of the commit `ref` names, or null when it names none. */
async function commitOf(
  dir: string,
  ref: string,
  config: readonly string[],
): Promise<string | null> {
  const sha = (
    await git(
      dir,
      ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
      config,
    )
  )?.trim();
  return sha === undefined || sha === '' ? null : sha;
}

async function refExists(
  dir: string,
  ref: string,
  config: readonly string[],
): Promise<boolean> {
  const found = await git(
    dir,
    ['rev-parse', '--verify', '--quiet', ref],
    config,
  );
  return found !== null && found.trim() !== '';
}

/**
 * The default branch of the `origin` remote, as a ref this checkout holds — or
 * null for a repository with no such remote.
 *
 * `origin/HEAD` is what a clone records; a repository that was `git init`ed
 * and then given a remote never has it, so the two usual names are tried
 * behind it rather than treating its absence as "no upstream".
 */
export async function defaultRemoteBranch(
  dir: string,
  config: readonly string[],
): Promise<string | null> {
  for (const ref of [
    'refs/remotes/origin/HEAD',
    'refs/remotes/origin/main',
    'refs/remotes/origin/master',
  ]) {
    if (await refExists(dir, ref, config)) {
      return ref;
    }
  }
  return null;
}

/**
 * The repository path of the `origin` remote, in lower case, from any URL form:
 * `owner/repo` on GitHub, the whole `group/subgroup/project` on any other host.
 */
async function originRepository(
  dir: string,
  config: readonly string[],
): Promise<string | null> {
  const url = (await git(dir, ['remote', 'get-url', 'origin'], config))?.trim();
  const remote =
    /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/iu.exec(
      url ?? '',
    ) ?? /^[^@/\s]+@([^:/]+):(.+)$/u.exec(url ?? '');
  const path = remote?.[2]?.replace(/(?:\.git)?\/*$/u, '');
  if (remote?.[1] !== undefined && path !== undefined && path.includes('/')) {
    const host = remote[1].toLowerCase();
    return (
      host === GITHUB_HOST ? path.split('/').slice(-2).join('/') : path
    ).toLowerCase();
  }
  const match = /[:/]([^/:]+\/[^/]+?)(?:\.git)?\/?$/u.exec(url ?? '');
  return match?.[1]?.toLowerCase() ?? null;
}

/**
 * Whether a detached HEAD belongs to a pull request: behind or past its head,
 * through the remote branch or the head commit, and not yet on its base. Only a
 * definite "no" from the base counts, because a commit already there belongs to
 * a pull request beneath this one.
 */
async function detachedHeadIsOnPullRequest(
  dir: string,
  { headRefName, headRefOid, baseRefName }: ChangesPullRequest,
  config: readonly string[],
  at = 'HEAD',
): Promise<boolean> {
  const ancestry = (older: string, newer: string): Promise<number | null> =>
    gitExitCode(dir, ['merge-base', '--is-ancestor', older, newer], config);
  const tips = [
    `refs/remotes/origin/${headRefName}`,
    ...(headRefOid === undefined ? [] : [headRefOid]),
  ];
  for (const tip of tips) {
    if ((await ancestry(at, tip)) === 0 || (await ancestry(tip, at)) === 0) {
      const base = `refs/remotes/origin/${baseRefName}`;
      return (await ancestry(at, base)) === EXIT_NO;
    }
  }
  return false;
}

/**
 * The open pull request a folder is on, among those of its own repository: the
 * one whose head branch it has checked out, else one whose head commit it sits at.
 *
 * A DETACHED folder also counts at a commit behind or past that head, since a
 * review worktree stays behind when the branch moves on and takes commits of its
 * own. A named branch never does: any branch cut from the same history sits
 * behind every head above it.
 */
async function folderPullRequest(
  dir: string,
  pullRequests: readonly ChangesPullRequest[],
  config: readonly string[],
): Promise<ChangesPullRequest | null> {
  const own = pullRequests.filter(({ state }) => (state ?? 'open') === 'open');
  if (own.length === 0) {
    return null;
  }
  const reading = await git(
    dir,
    ['rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD'],
    config,
  );
  const [head = null, symbolic = null] = reading?.trim().split('\n') ?? [];
  const match =
    own.find(({ headRefName }) => `refs/heads/${headRefName}` === symbolic) ??
    own.find(({ headRefOid }) => headRefOid === head);
  if (match !== undefined || symbolic !== 'HEAD') {
    return match ?? null;
  }
  for (const pullRequest of own) {
    if (await detachedHeadIsOnPullRequest(dir, pullRequest, config)) {
      return pullRequest;
    }
  }
  return null;
}

/** One of the thread's folders, as `git worktree list` names where it stands. */
interface ThreadFolder {
  path: string;
  head: string | null;
  branch: string | null;
}

async function threadFolders(
  dir: string,
  paths: readonly string[],
  config: readonly string[],
): Promise<ThreadFolder[]> {
  if (paths.length < 2) {
    return [];
  }
  const entries =
    (await readWorktreeEntries((args) => git(dir, args, config))) ?? [];
  const entryAt = (path: string): WorktreeEntry | undefined =>
    entries.find((entry) => entry.path === path);
  return Promise.all(
    paths.map(async (path) => {
      // The thread's own folder may lie inside its checkout or behind a link.
      const entry =
        entryAt(path) ??
        entryAt(
          (await git(path, ['rev-parse', '--show-toplevel'], config))?.replace(
            /\n$/,
            '',
          ) ?? '',
        );
      return { path, head: entry?.head ?? null, branch: entry?.branch ?? null };
    }),
  );
}

/**
 * Whether `dir` is the folder its pull request is read from: the one with its
 * branch checked out, else the first of the thread's folders standing on it.
 * Every other one is a copy, such as a reviewer's.
 */
async function holdsPullRequest(
  dir: string,
  pullRequest: ChangesPullRequest,
  folders: readonly ThreadFolder[],
  config: readonly string[],
): Promise<boolean> {
  const branch = `refs/heads/${pullRequest.headRefName}`;
  const at = folders.findIndex(({ path }) => path === dir);
  if (folders.some((folder) => folder.branch === branch)) {
    return folders[at]?.branch === branch;
  }
  for (const earlier of folders.slice(0, Math.max(at, 0))) {
    if (
      earlier.head !== null &&
      (earlier.head === pullRequest.headRefOid ||
        (earlier.branch === null &&
          (await detachedHeadIsOnPullRequest(
            dir,
            pullRequest,
            config,
            earlier.head,
          ))))
    ) {
      return false;
    }
  }
  return true;
}

const OTHER_WORK = 'this chat’s other work';

/** Commits counted somewhere else in the thread, and what they are called there. */
interface CountedCommit {
  sha: string;
  ref: string;
}

/**
 * The heads whose commits a folder does not count again: every pull request of
 * the thread, merged ones too, the folders pull requests are read from, and the
 * folders read before it. The thread's own folder is passed over once it left
 * the start, since only what is uncommitted there is counted.
 */
async function countedElsewhere(
  dir: string,
  sha: string,
  pullRequests: readonly ChangesPullRequest[],
  folders: readonly ThreadFolder[],
  config: readonly string[],
): Promise<CountedCommit[]> {
  const heads = pullRequests.flatMap(({ headRefOid, headRefName }) =>
    headRefOid === undefined ? [] : [{ sha: headRefOid, ref: headRefName }],
  );
  const remotes = new Map(
    pullRequests.map(({ headRefName }) => [
      `refs/remotes/origin/${headRefName}`,
      headRefName,
    ]),
  );
  const [known, fetched] = await Promise.all([
    heads.length === 0
      ? null
      : git(
          dir,
          [
            'rev-list',
            '--no-walk',
            '--ignore-missing',
            ...heads.map((head) => head.sha),
          ],
          config,
        ),
    remotes.size === 0
      ? null
      : git(
          dir,
          [
            'for-each-ref',
            '--format=%(objectname) %(refname)',
            ...remotes.keys(),
          ],
          config,
        ),
  ]);
  const present = new Set(known?.split('\n') ?? []);
  const counted = heads.filter((head) => present.has(head.sha));
  for (const line of fetched?.split('\n') ?? []) {
    const ref = remotes.get(line.slice(line.indexOf(' ') + 1));
    if (ref !== undefined) {
      counted.push({ sha: line.slice(0, line.indexOf(' ')), ref });
    }
  }
  const at = folders.findIndex(({ path }) => path === dir);
  const open = new Set(
    pullRequests
      .filter(({ state }) => (state ?? 'open') === 'open')
      .map(({ headRefName }) => `refs/heads/${headRefName}`),
  );
  for (const [index, folder] of folders.entries()) {
    if (
      folder.head === null ||
      index === at ||
      (index > at && !open.has(folder.branch ?? ''))
    ) {
      continue;
    }
    const left =
      index === 0 &&
      (await gitExitCode(
        dir,
        ['merge-base', '--is-ancestor', sha, folder.head],
        config,
      )) !== 0;
    if (!left) {
      counted.push({ sha: folder.head, ref: basename(folder.path) });
    }
  }
  return counted;
}

/**
 * The newest commit HEAD shares with the default remote branch or with work
 * counted elsewhere, when it lies past `start`: a commit is counted once in the
 * thread, however many folders have it. A merge can leave several such commits;
 * the default branch's is taken then, since the rest reached it squashed.
 */
async function sharedBaseSince(
  dir: string,
  start: string,
  counted: readonly CountedCommit[],
  config: readonly string[],
): Promise<GitUpstreamBase | null> {
  const remote = await defaultRemoteBranch(dir, config);
  const shared = await git(
    dir,
    [
      'merge-base',
      '--all',
      'HEAD',
      start,
      ...(remote === null ? [] : [remote]),
      ...new Set(counted.map(({ sha }) => sha)),
    ],
    config,
  );
  const bases = shared?.split('\n').filter((line) => line !== '') ?? [];
  if (bases.includes(start)) {
    return null;
  }
  const holds = async (older: string, newer: string): Promise<boolean> =>
    (await gitExitCode(
      dir,
      ['merge-base', '--is-ancestor', older, newer],
      config,
    )) === 0;
  const past: string[] = [];
  for (const base of bases) {
    if (!(await holds(start, base))) {
      continue;
    }
    if (remote !== null && (await holds(base, remote))) {
      return { sha: base, ref: await shortRef(dir, remote, config) };
    }
    past.push(base);
  }
  const [base] = past;
  if (base === undefined) {
    return null;
  }
  return {
    sha: base,
    ref: counted.find(({ sha }) => sha === base)?.ref ?? OTHER_WORK,
  };
}

/** `origin/HEAD` as the branch it points at, which is the word a reader knows. */
async function shortRef(
  dir: string,
  remote: string,
  config: readonly string[],
): Promise<string> {
  const name = (
    await git(dir, ['rev-parse', '--abbrev-ref', remote], config)
  )?.trim();
  return name || remote.replace(/^refs\/remotes\//, '');
}

/** The remote ref of the base branch of a folder's pull request, when fetched. */
async function pullRequestBaseRef(
  dir: string,
  pullRequest: ChangesPullRequest | null,
  config: readonly string[],
): Promise<string | null> {
  if (pullRequest === null) {
    return null;
  }
  const ref = `refs/remotes/origin/${pullRequest.baseRefName}`;
  return (await refExists(dir, ref, config)) ? ref : null;
}

/**
 * The commit to measure against INSTEAD of the chat's start, once the checkout
 * shares newer history with the remote than the start — and the ref it was
 * found through — or null when the start is still the right base.
 *
 * A pull keeps HEAD descending from the start, so the branch-switch guard in
 * {@link readChangesSince} never fires, and a diff against the start then
 * lists every file the pulled commits touched: REPORTED as "a lot of strange
 * changes" on a chat that had fast-forwarded `main` by 51 upstream commits and
 * edited ten files of its own — the dialog listed 194. None of the 184 were
 * this chat's work, and nothing on screen said which ten were.
 *
 * The newest commit HEAD shares with the default remote branch is where the
 * chat's own work begins: everything at or below it is already upstream. That
 * is true whether it got there by a pull or by the chat's own commits being
 * merged, which is why the answer names the REF rather than a cause — the
 * dialog cannot tell the two apart and must not claim either. It is used only
 * when it lies AT OR PAST the start — a stale remote ref, or a chat begun on a
 * branch already ahead of the remote, answers with an older commit, and
 * measuring against that would put upstream's own changes back in. A
 * repository with no remote, or one whose shared commit IS the start, keeps
 * the start.
 *
 * A folder on an open pull request is measured from that pull request's base
 * branch first: a branch stacked on another would otherwise list the whole
 * stack beneath it, which GitHub does not count. A base that lies before the
 * start leaves the default branch to answer.
 */
async function upstreamBaseSince(
  dir: string,
  sha: string,
  config: readonly string[],
  pullRequest: ChangesPullRequest | null,
): Promise<GitUpstreamBase | null> {
  for (const remote of [
    await pullRequestBaseRef(dir, pullRequest, config),
    await defaultRemoteBranch(dir, config),
  ]) {
    const base =
      remote === null ? null : await baseSharedWith(dir, remote, sha, config);
    if (base !== null) {
      return base;
    }
  }
  return null;
}

/** The newest commit HEAD shares with `remote`, when it lies past `sha`. */
async function baseSharedWith(
  dir: string,
  remote: string,
  sha: string,
  config: readonly string[],
): Promise<GitUpstreamBase | null> {
  const shared = (
    await git(dir, ['merge-base', 'HEAD', remote], config)
  )?.trim();
  if (shared === undefined || shared === '' || shared === sha) {
    return null;
  }
  const pastStart =
    (await git(dir, ['merge-base', '--is-ancestor', sha, shared], config)) !==
    null;
  if (!pastStart) {
    return null;
  }
  return { sha: shared, ref: await shortRef(dir, remote, config) };
}

/**
 * What has changed in a folder since one commit — including files that were
 * created and never `git add`ed.
 *
 * READ-ONLY by construction: every command here reports, none writes. That is
 * not incidental — the obvious way to make an untracked file appear in a diff is
 * `git add -N`, which mutates the index of the user's own checkout, and a view
 * that exists to show what an agent did must not itself change the tree.
 *
 * The untracked half is the part a plain `git diff <sha>` silently drops, and
 * dropping it is the failure this pairing exists to prevent: an agent that wrote
 * a new file and did not stage it would show as having changed nothing.
 *
 * Every failure is ONE outcome — an empty list with a reason — on the rule
 * `readGitInfo` follows: a caller wants to know whether to draw a view, and half
 * an answer presented as a whole one is worse than none.
 *
 * `workFolder` reads a worktree one of the thread's agents made rather than the
 * thread's own folder: its commits and its edits to tracked files are the work,
 * and a file it never added (a log, a build output) is not, so none is listed.
 * When it does not descend from `sha` (cut from `origin/main` while the chat sat
 * on unpushed commits) it is measured from where the two histories meet, not
 * reduced to what is uncommitted. `pullRequests` are the thread's; see
 * `upstreamBaseSince`. `folders` are all of the thread's folders, its own first,
 * so that a commit several of them hold is counted in one ({@link countedElsewhere}).
 *
 * The files come without their text, which {@link readChangeTexts} gives for the
 * ones drawn. At most {@link FOLDER_READS_AT_ONCE} folders are read at once,
 * whoever asks: a thread with a dozen work folders asks for all of them
 * together, and each read walks its whole tree.
 */
export function readChangesSince(
  dir: string,
  sha: string,
  workFolder = false,
  pullRequests: readonly ChangesPullRequest[] = [],
  folders: readonly string[] = [],
): Promise<GitChanges> {
  return folderReads(() =>
    readChanges(dir, sha, workFolder, pullRequests, folders),
  );
}

const FOLDER_READS_AT_ONCE = 2;
const folderReads = createLimit(FOLDER_READS_AT_ONCE);

const GIT_FAILED = 'git could not read this folder’s changes.';

/** What a folder's changes are measured against. */
interface FolderBase {
  base: string;
  upstreamBase: GitUpstreamBase | null;
  movedOffStart: boolean;
  /** The open pull request the folder is read for. */
  pullRequest: ChangesPullRequest | null;
}

async function folderBase(
  dir: string,
  sha: string,
  workFolder: boolean,
  pullRequests: readonly ChangesPullRequest[],
  folders: readonly string[],
  config: readonly string[],
): Promise<FolderBase | { unavailableReason: string; failed?: true }> {
  // Asked BEFORE the diff, because the sentence differs and the difference
  // matters: a commit git cannot resolve is a rewritten history (a rebase, a
  // reset, a re-cloned checkout), where an empty diff would read as "nothing has
  // changed" about a tree that may have changed entirely.
  const relation = await baseRelation(dir, sha, config);
  if (relation === null) {
    return { unavailableReason: GIT_FAILED, failed: true };
  }
  if (relation === 'missing') {
    return {
      unavailableReason:
        'The commit this chat started at is no longer in this checkout — its history was rewritten or the folder was replaced.',
    };
  }
  // A checkout that no longer DESCENDS from the start — a branch switched, a
  // pull request checked out for review — would list every file the two
  // branches differ in, none of which this chat touched. Measured against HEAD
  // instead, the list is what is uncommitted now, and `movedOffStart` says why.
  const start =
    relation === 'descends'
      ? sha
      : workFolder
        ? (await git(dir, ['merge-base', sha, 'HEAD'], config))?.trim() || null
        : null;
  if (start === null) {
    return {
      base: 'HEAD',
      upstreamBase: null,
      movedOffStart: true,
      pullRequest: null,
    };
  }
  const origin =
    pullRequests.length === 0 ? null : await originRepository(dir, config);
  const own = pullRequests.filter(
    ({ repository }) => repository.toLowerCase() === origin,
  );
  const [on, held] = await Promise.all([
    folderPullRequest(dir, own, config),
    threadFolders(dir, folders, config),
  ]);
  const pullRequest =
    on !== null && (await holdsPullRequest(dir, on, held, config)) ? on : null;
  const upstreamBase =
    pullRequest === null
      ? await sharedBaseSince(
          dir,
          start,
          await countedElsewhere(dir, sha, own, held, config),
          config,
        )
      : await upstreamBaseSince(dir, start, config, pullRequest);
  return {
    base: upstreamBase?.sha ?? start,
    upstreamBase,
    movedOffStart: false,
    pullRequest,
  };
}

/** The commit a folder's own work starts from, for listing its commits; null when it cannot be told. */
export async function readChangesBase(
  dir: string,
  sha: string,
): Promise<string | null> {
  const repository = await openRepository(dir);
  if (typeof repository === 'string') {
    return null;
  }
  const { config } = repository;
  const measured = await folderBase(dir, sha, true, [], [], config);
  return 'base' in measured ? commitOf(dir, measured.base, config) : null;
}

async function readChanges(
  dir: string,
  sha: string,
  workFolder: boolean,
  pullRequests: readonly ChangesPullRequest[],
  folders: readonly string[],
): Promise<GitChanges> {
  const unreadable = (
    why: Pick<GitChanges, 'unavailableReason' | 'failed'>,
  ): GitChanges => ({
    changes: [],
    truncated: false,
    movedOffStart: false,
    upstreamBase: null,
    baseSha: null,
    pullRequest: null,
    ...why,
  });
  const repository = await openRepository(dir);
  if (repository === 'unsafe') {
    return unreadable({
      unavailableReason: GIT_FAILED,
      ...((await exists(dir)) ? { failed: true } : {}),
    });
  }
  if (repository === 'not-repo') {
    return unreadable({ unavailableReason: 'Not a git repository.' });
  }
  const { config } = repository;
  const measured = await folderBase(
    dir,
    sha,
    workFolder,
    pullRequests,
    folders,
    config,
  );
  if ('unavailableReason' in measured) {
    return unreadable(measured);
  }
  const { base, upstreamBase, movedOffStart, pullRequest } = measured;

  // Both halves must speak the SAME path language over the SAME scope, and by
  // default they do not: `diff` reports repo-root-relative paths for the whole
  // repository, while `ls-files` reports cwd-relative paths for the cwd's
  // subtree alone. A chat opened in `apps/ui` of a monorepo would list a change
  // as `apps/ui/x.ts` and a new file as `x.ts` — one list, two meanings, and
  // identical basenames colliding on the row key — while a new file written
  // elsewhere in the repo vanished entirely, which is the exact loss pairing
  // `ls-files` with the diff exists to prevent. `--full-name` fixes the
  // language and the `:/` pathspec fixes the scope.
  const [tracked, untracked, baseSha] = await Promise.all([
    readTrackedChanges(dir, base, config),
    workFolder ? Promise.resolve([]) : listUntracked(dir, repository),
    commitOf(dir, base, config),
  ]);
  if (tracked === null || untracked === null) {
    return unreadable({ unavailableReason: GIT_FAILED, failed: true });
  }

  const listed: (Omit<GitChange, 'hash'> & { hash: string | null })[] =
    tracked.map(({ letter, path, oldPath, figures }) => ({
      path,
      status: statusOf(letter),
      oldPath,
      added: figures?.added ?? null,
      removed: figures?.removed ?? null,
      hash: figures?.hash ?? null,
      lines: figures?.lines ?? 0,
    }));

  // Every path is repo-root-relative now, so the bodies must be read FROM the
  // repo root — `dir` may be a subdirectory of it.
  const { root } = repository;
  const [texts, lineCounts] = await Promise.all([
    Promise.all(
      untracked
        .slice(0, MAX_UNTRACKED_HASHED)
        .map((path) => untrackedText(root, path, config)),
    ),
    countUntrackedLines(root, untracked, UNTRACKED_COUNT_LIMITS),
  ]);
  for (const [index, path] of untracked.entries()) {
    const added = lineCounts[index] ?? null;
    const text = texts[index] ?? null;
    listed.push({
      path,
      status: 'untracked',
      oldPath: null,
      added,
      removed: added === null ? null : 0,
      hash: text === null ? null : textHash(text),
      lines: added ?? 0,
    });
  }

  listed.sort((a, b) => a.path.localeCompare(b.path));
  return {
    changes: await mapLimited(
      listed.slice(0, MAX_FOLDER_CHANGES),
      UNTRACKED_READ_CONCURRENCY,
      async ({ hash, ...change }): Promise<GitChange> => ({
        ...change,
        hash: hash ?? textHash(await fileStamp(join(root, change.path))),
      }),
    ),
    truncated: listed.length > MAX_FOLDER_CHANGES,
    unavailableReason: null,
    movedOffStart,
    upstreamBase,
    baseSha,
    pullRequest:
      pullRequest === null
        ? null
        : {
            repository: pullRequest.repository,
            headRefName: pullRequest.headRefName,
          },
  };
}

async function exists(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    () => false,
  );
}

/** What tells a file whose text was not read apart from itself changed: its size and time. */
async function fileStamp(path: string): Promise<string> {
  try {
    const { size, mtimeMs } = await lstat(path);
    return `${size}:${mtimeMs}`;
  } catch {
    return '';
  }
}

/**
 * A new file as an addition. `--no-index` against the empty device renders it
 * without `git add -N`, which would write to the user's index.
 */
async function untrackedText(
  root: string,
  path: string,
  config: readonly string[],
): Promise<string | null> {
  return boundedDiff(
    await git(
      root,
      ['diff', ...SAFE_DIFF, '--no-index', '--', '/dev/null', path],
      config,
      true,
    ),
  );
}

/**
 * The text of some of a folder's listed files, for the ones being drawn. A new
 * file is read only while git lists it as untracked and not ignored: the path
 * comes from the window, a paired phone's included, and names nothing else.
 */
export async function readChangeTexts({
  dir,
  base,
  files,
}: ChangeTextRequest): Promise<ChangeText[]> {
  const repository = await openRepository(dir);
  if (typeof repository === 'string') {
    throw new Error(GIT_FAILED);
  }
  const { config, root } = repository;
  const wanted = files.filter(({ status }) => status !== 'untracked');
  const fresh = files.flatMap(({ status, path }) =>
    status === 'untracked' ? [path] : [],
  );
  const [tracked, listed] = await Promise.all([
    wanted.length === 0
      ? new Map<string, string>()
      : trackedTexts(dir, base, config, wanted),
    fresh.length === 0 ? '' : listUntrackedAmong(dir, fresh, config),
  ]);
  const untracked = new Set(listed.split('\0'));
  return Promise.all(
    files.map(async ({ status, path }) => ({
      path,
      status,
      diff:
        status !== 'untracked'
          ? boundedDiff(tracked.get(path) ?? null)
          : untracked.has(path)
            ? await untrackedText(root, path, config)
            : '',
    })),
  );
}

async function listUntrackedAmong(
  dir: string,
  paths: readonly string[],
  config: readonly string[],
): Promise<string> {
  const listed = await git(
    dir,
    [
      'ls-files',
      '-z',
      '--others',
      '--exclude-standard',
      '--full-name',
      '--',
      ...paths.map(literalPath),
    ],
    config,
  );
  if (listed === null) {
    throw new Error(GIT_FAILED);
  }
  return listed;
}

const literalPath = (path: string): string => `:(top,literal)${path}`;

/** Texts by path; a file whose text alone is too much for one call, or that git refuses, is missing. */
async function trackedTexts(
  dir: string,
  base: string,
  config: readonly string[],
  files: ChangeTextRequest['files'],
): Promise<Map<string, string>> {
  const paths = files.flatMap(({ path, oldPath }) =>
    oldPath === null ? [path] : [path, oldPath],
  );
  try {
    const { stdout } = await execFileAsync(
      'git',
      [...config, ...patchArgs(base), '--', ...paths.map(literalPath)],
      {
        cwd: dir,
        env: gitReadEnv(),
        timeout: DIFF_TIMEOUT_MS,
        maxBuffer: DIFF_MAX_BYTES,
      },
    );
    const read = new Map(
      parseRawDiff(stdout).flatMap(({ path, body }) =>
        body === null ? [] : [[path, body] as const],
      ),
    );
    return new Map(files.map(({ path }) => [path, read.get(path) ?? '']));
  } catch (error) {
    if (timedOut(error)) {
      throw new Error(GIT_FAILED, { cause: error });
    }
  }
  if (files.length === 1) {
    return new Map();
  }
  const middle = Math.ceil(files.length / 2);
  return new Map([
    ...(await trackedTexts(dir, base, config, files.slice(0, middle))),
    ...(await trackedTexts(dir, base, config, files.slice(middle))),
  ]);
}

function timedOut(error: unknown): boolean {
  return (
    error instanceof Error &&
    'killed' in error &&
    error.killed === true &&
    !('code' in error && error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
  );
}

/**
 * The prefixes the headers are matched against ({@link patchHeaderOf}), asked for rather than
 * left to `diff.noprefix` and `diff.mnemonicPrefix`, which would rename them to nothing or to
 * `c/` and `w/` and leave every file without its diff.
 */
const PATCH_PREFIXES = ['--src-prefix=a/', '--dst-prefix=b/'];

const TRACKED_DIFF = ['diff', ...SAFE_DIFF, IGNORE_SUBMODULE_WORKTREES];

const patchArgs = (base: string): string[] => [
  ...TRACKED_DIFF,
  '-z',
  '--raw',
  '-p',
  ...PATCH_PREFIXES,
  base,
];

type TrackedChange = ChangeEntry & { figures: DiffFigures | null };

/**
 * The files `base` and the tree differ in, from one `git diff` read as it
 * arrives. A diff git cannot produce, such as over a text a partial clone never
 * downloaded, leaves the names alone; null when it did not answer in time or has
 * no names either.
 */
async function readTrackedChanges(
  dir: string,
  base: string,
  config: readonly string[],
): Promise<TrackedChange[] | null> {
  const figures = new PatchFigures();
  const ended = await new Promise<'read' | 'refused' | 'cut-off'>((resolve) => {
    const child = spawn('git', [...config, ...patchArgs(base)], {
      cwd: dir,
      env: gitReadEnv(),
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: DIFF_TIMEOUT_MS,
    });
    child.stdout.on('data', (chunk: Buffer) => figures.push(chunk));
    child.once('error', () => resolve('cut-off'));
    child.once('close', (code) =>
      resolve(code === 0 ? 'read' : code === null ? 'cut-off' : 'refused'),
    );
  });
  if (ended !== 'refused') {
    return ended === 'read' ? figures.end() : null;
  }
  const names = await git(
    dir,
    [...TRACKED_DIFF, '-z', '--name-status', base],
    config,
  );
  return names === null
    ? null
    : parseChangeList(names).map((entry) => ({ ...entry, figures: null }));
}

/**
 * How many untracked files are read to count their lines. A tree with more is a build
 * output directory rather than work, and a total says it is a floor.
 */
const MAX_UNTRACKED_COUNTED = 2_000;

/**
 * The largest untracked file whose lines are counted. Past it a file is a log, a dump or a
 * generated bundle rather than lines somebody wrote, and reading it after every turn would
 * cost the Electron process its whole size each time; it is left out and the total is a floor.
 */
const MAX_UNTRACKED_FILE_BYTES = 4 * 1024 * 1024;

/** How many untracked files are read at once. */
const UNTRACKED_READ_CONCURRENCY = 8;

/** The prefix git reads to decide a file is binary. */
const BINARY_PROBE_BYTES = 8_000;

/**
 * How long the untracked half of one total may take before the rest is left uncounted. Short,
 * because a quit waits on a measurement in flight (`LINE_FLUSH_TIMEOUT_MS`), and a tree whose
 * untracked files take longer than this to read is a build output rather than work.
 */
const UNTRACKED_READ_BUDGET_MS = 5_000;

/**
 * Lines in one untracked file, as `git diff --numstat` would count its addition: every
 * newline, plus a last line with none. Null for a file that is not counted: one git would
 * call binary (a NUL in its first {@link BINARY_PROBE_BYTES}), one past
 * {@link MAX_UNTRACKED_FILE_BYTES}, anything that is not a regular file or a symlink, and
 * anything reached after `deadline`.
 *
 * Read off disk rather than diffed against `/dev/null`: that is a process per file, and a
 * read runs none of the repository's filters. A symlink is one line, its target, which is
 * how git stores it, and is never followed — the file is opened with `O_NOFOLLOW`, so a link
 * swapped in after the `lstat` is refused rather than read, and `O_NONBLOCK`, so a pipe
 * swapped in cannot hold the open.
 */
async function untrackedLineCount(
  path: string,
  deadline: number,
  maxBytes: number,
  now: () => number,
): Promise<number | null> {
  if (now() > deadline) {
    return null;
  }
  let info;
  try {
    info = await lstat(path);
  } catch {
    return null;
  }
  if (info.isSymbolicLink()) {
    return 1;
  }
  if (!info.isFile() || info.size > maxBytes) {
    return null;
  }
  if (info.size === 0) {
    return 0;
  }
  let handle;
  try {
    handle = await open(
      path,
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK,
    );
  } catch {
    return null;
  }
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.size > maxBytes) {
      return null;
    }
    let lines = 0;
    let last = 0;
    let probed = 0;
    // Bounded to the size that was checked: a file still being written (a log a background
    // command appends to) is read to where it stood, not chased as it grows.
    for await (const chunk of handle.createReadStream({
      autoClose: false,
      start: 0,
      end: opened.size - 1,
    }) as AsyncIterable<Buffer>) {
      if (now() > deadline) {
        return null;
      }
      if (probed < BINARY_PROBE_BYTES) {
        const window = chunk.subarray(0, BINARY_PROBE_BYTES - probed);
        if (window.includes(0)) {
          return null;
        }
        probed += window.length;
      }
      for (
        let at = chunk.indexOf(0x0a);
        at !== -1;
        at = chunk.indexOf(0x0a, at + 1)
      ) {
        lines += 1;
      }
      last = chunk[chunk.length - 1] ?? last;
    }
    return last === 0x0a ? lines : lines + 1;
  } catch {
    return null;
  } finally {
    await handle.close().catch(() => undefined);
  }
}

/** What bounds the line count of a folder's untracked files, for both readers here. */
export interface UntrackedCountLimits {
  maxUntrackedFiles: number;
  maxUntrackedFileBytes: number;
  untrackedBudgetMs: number;
  /** The clock the budget is read against — injectable so a spec can pass the deadline mid-read. */
  now?: () => number;
}

const UNTRACKED_COUNT_LIMITS: UntrackedCountLimits = {
  maxUntrackedFiles: MAX_UNTRACKED_COUNTED,
  maxUntrackedFileBytes: MAX_UNTRACKED_FILE_BYTES,
  untrackedBudgetMs: UNTRACKED_READ_BUDGET_MS,
};

/**
 * The files git does not track and does not ignore, repo-root-relative and over the whole
 * repository. NUL-separated: a newline-separated listing C-quotes a name holding a tab, a
 * newline or a quote, and the quoted name then names no file.
 */
async function listUntracked(
  dir: string,
  { config, root }: { config: readonly string[]; root: string },
): Promise<string[] | null> {
  const out = await git(
    dir,
    ['ls-files', '-z', '--others', '--exclude-standard', '--full-name', ':/'],
    config,
  );
  if (out === null) {
    return null;
  }
  const paths = out.split('\0').filter((path) => path !== '');
  if (!paths.some((path) => path.endsWith('/'))) {
    return paths;
  }
  const entries = await readWorktreeEntries((args) => git(dir, args, config));
  const worktrees = new Set((entries ?? []).map((entry) => entry.path));
  return paths.filter(
    (path) =>
      !path.endsWith('/') || !worktrees.has(join(root, path.slice(0, -1))),
  );
}

/** Each path's line count by {@link untrackedLineCount}, null past `limits`. */
async function countUntrackedLines(
  root: string,
  paths: readonly string[],
  limits: UntrackedCountLimits,
): Promise<(number | null)[]> {
  const now = limits.now ?? Date.now;
  const deadline = now() + limits.untrackedBudgetMs;
  const counted = await mapLimited(
    paths.slice(0, limits.maxUntrackedFiles),
    UNTRACKED_READ_CONCURRENCY,
    (path) =>
      untrackedLineCount(
        join(root, path),
        deadline,
        limits.maxUntrackedFileBytes,
        now,
      ),
  );
  return paths.map((_, index) => counted[index] ?? null);
}

/**
 * The lines a folder has added and removed since `sha`, tracked and untracked files
 * together.
 *
 * Counted, never diffed: the tracked half is one `git diff --numstat`, which reads no
 * bodies and so has no output budget to overflow, and the untracked half reads the files
 * themselves ({@link untrackedLineCount}).
 *
 * Measured against `sha` even after a pull: a commit that reaches the default branch stays
 * in the total, so a total never falls because work was merged. The cost is that commits a
 * pull brought in count toward the folder, which the Stats hint says.
 *
 * {@link ChangesBaseUnreachable} when git says `sha` is gone or the checkout no longer
 * descends from it: a total against HEAD would be another basis. Null when the read failed, and it has to
 * stay null: a failure answered as `+0 −0` claims nothing changed in a folder nobody could
 * read. Also null when changes exist but none of them could be counted.
 *
 * `partial` marks a total that is a floor: a binary file, or an untracked file that was not
 * read — past {@link MAX_UNTRACKED_COUNTED} files, past {@link MAX_UNTRACKED_FILE_BYTES}, or
 * past the read budget — is left out of the sums rather than guessed.
 */
export async function readChangesTotals(
  dir: string,
  sha: string,
  limits: UntrackedCountLimits = UNTRACKED_COUNT_LIMITS,
): Promise<ChangesTotals | ChangesBaseUnreachable | null> {
  const repository = await openRepository(dir);
  if (typeof repository === 'string') {
    return null;
  }
  const { config, root } = repository;
  // Only an answer git actually GAVE moves the baseline: a folder that left the commit, or
  // a commit it no longer has. A failed check is unmeasured, never "unreachable" — the
  // caller replaces a baseline it is told is unreachable, and a timeout must not do that.
  const relation = await baseRelation(dir, sha, config);
  if (relation === null) {
    return null;
  }
  if (relation !== 'descends') {
    return { baseUnreachable: true };
  }
  const [numstat, untracked] = await Promise.all([
    git(
      dir,
      ['diff', ...SAFE_DIFF, IGNORE_SUBMODULE_WORKTREES, '--numstat', sha],
      config,
    ),
    listUntracked(dir, repository),
  ]);
  if (numstat === null || untracked === null) {
    return null;
  }

  let added = 0;
  let removed = 0;
  let files = 0;
  let counted = 0;
  for (const line of numstat.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    files += 1;
    // `added<TAB>removed<TAB>path`; a binary file reports `-` for both.
    const [plus, minus] = line.split('\t');
    if (plus === undefined || minus === undefined || plus === '-') {
      continue;
    }
    added += Number(plus);
    removed += Number(minus);
    counted += 1;
  }

  files += untracked.length;
  for (const count of await countUntrackedLines(root, untracked, limits)) {
    if (count !== null) {
      added += count;
      counted += 1;
    }
  }

  // Changes, none of them countable (binary files, say), are not measured rather than +0 −0.
  if (files > 0 && counted === 0) {
    return null;
  }
  return {
    linesAdded: added,
    linesRemoved: removed,
    partial: counted < files,
  };
}
