import { execFile } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import type {
  ChangesBaseUnreachable,
  ChangesPullRequest,
  ChangesTotals,
  GitChange,
  GitChanges,
  GitUpstreamBase,
} from '../shared/contracts';
import { GITHUB_HOST } from '../shared/pull-request-ref';
import { createLimit, mapLimited } from './concurrency-limit';
import {
  gitReadEnv,
  IGNORE_SUBMODULE_WORKTREES,
  readSafeConfig,
} from './git-safe-config';
import { keyFilesOf } from './key-files';
import { readWorktreeEntries } from './worktree-list';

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

/**
 * How much one INVOCATION of git may return — a child-process `maxBuffer`, not
 * a budget for the payload.
 *
 * The distinction decides how this fails. The tracked half is ONE call for the
 * whole diff; when it overflows, the files are read again in parts, so only one
 * too large by itself goes without its diff ({@link bodiesInParts}). The
 * untracked half is one call per file, so each gets its own budget. What bounds what a reader actually receives is
 * {@link MAX_DIFF_LINES}, applied per body.
 */
const DIFF_MAX_BYTES = 8 * 1024 * 1024;

/** Beyond this the list stops being something a person reads. */
export const MAX_CHANGES = 500;

/**
 * How many NEW files get their contents shown. Each costs its own git call, and
 * a tree with hundreds of untracked files is a build output directory rather
 * than work somebody wants to read.
 */
const MAX_UNTRACKED_BODIES = 25;

/**
 * How many lines of ONE file's diff are carried.
 *
 * The renderer draws a DOM node per line, synchronously, when a row is
 * expanded — so an uncapped body is an unbounded element count on one click.
 * Nothing else along the path bounds it: `MAX_CHANGES` counts FILES,
 * `DIFF_MAX_BYTES` is a per-invocation `maxBuffer` rather than a payload budget,
 * and neither the IPC layer nor the dialog truncates.
 *
 * The untracked arm is what makes the cap necessary rather than tidy: those
 * bodies are `--no-index` against the empty device, so each is the WHOLE file
 * rendered as additions and its size tracks the file rather than the change. A
 * generated bundle or a checked-in fixture sitting untracked in the tree is an
 * ordinary thing to meet here.
 *
 * 2,000 lines is well past any diff a person reads in a dialog and comfortably
 * over the largest single-file change in this repository's history (6,952 lines
 * was a full lockfile rewrite), so what it truncates is the case nobody was
 * going to read anyway.
 */
const MAX_DIFF_LINES = 2_000;

/** One body, cut to {@link MAX_DIFF_LINES} and SAYING so where it was cut. */
export function boundedDiff(diff: string | null): string | null {
  if (diff === null) {
    return null;
  }
  const lines = diff.split('\n');
  if (lines.length <= MAX_DIFF_LINES) {
    return diff;
  }
  // The notice goes IN the body rather than on a field of its own: it belongs
  // at the point of the cut, where a reader meets it, and the alternative is a
  // wire field every consumer has to remember to render.
  return [
    ...lines.slice(0, MAX_DIFF_LINES),
    '',
    `… ${lines.length - MAX_DIFF_LINES} more lines — open the file to read the rest.`,
  ].join('\n');
}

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
 * made during the thread is what stands in for it.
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
  const made = await Promise.all(listed.map(worktreeMadeAt));
  return listed.filter((_, at) => (made[at] ?? -1) >= createdAfterMs);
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

/**
 * What `git diff -z --raw` lists for one changed file: its status letter, where it is now and,
 * for a rename or a copy, where it came from. `-z` leaves the paths unquoted, so a tab, a
 * quote or a newline in a name is one more character of it.
 */
interface ChangeEntry {
  letter: string;
  path: string;
  oldPath: string | null;
}

/**
 * The entries of `git diff -z --raw` (`:<modes> <shas> <status>\0<path>\0`) or
 * `-z --name-status` (`<status>\0<path>\0`); a rename or a copy carries two paths, the
 * source first.
 */
function parseChangeList(list: string): ChangeEntry[] {
  const fields = list.split('\0');
  const entries: ChangeEntry[] = [];
  for (let at = 0; at < fields.length;) {
    const head = fields[at++]!;
    if (head === '') {
      continue;
    }
    const letter = head.slice(head.lastIndexOf(' ') + 1);
    const moved = letter.startsWith('R') || letter.startsWith('C');
    const oldPath = moved ? (fields[at++] ?? '') : null;
    const path = fields[at++] ?? '';
    if (path !== '') {
      entries.push({ letter, path, oldPath });
    }
  }
  return entries;
}

const NAMED_ESCAPES = 'abtnvfr';

/** One character as git escapes it inside a quoted name, or null when it prints as it is. */
function escapedName(char: string): string | null {
  if (char === '"' || char === '\\') {
    return `\\${char}`;
  }
  const code = char.charCodeAt(0);
  if (code >= 7 && code <= 13) {
    return `\\${NAMED_ESCAPES[code - 7]}`;
  }
  if (code < 0x20 || code === 0x7f) {
    return `\\${code.toString(8).padStart(3, '0')}`;
  }
  return null;
}

/**
 * A path as git prints it in a patch header with `core.quotePath` off: between double quotes,
 * with a backslash escape for each quote, backslash and control character, when it holds one.
 */
function quotedName(name: string): string {
  let escaped = '';
  let quote = false;
  for (const char of name) {
    const escape = escapedName(char);
    escaped += escape ?? char;
    quote ||= escape !== null;
  }
  return quote ? `"${escaped}"` : escaped;
}

/** The header line git prints before an entry's diff, built from its real paths. */
function patchHeaderOf(entry: ChangeEntry): string {
  return `diff --git ${quotedName(`a/${entry.oldPath ?? entry.path}`)} ${quotedName(`b/${entry.path}`)}`;
}

/**
 * Split one unified diff into its per-file bodies, keyed by each body's own header line.
 *
 * The whole diff is taken in ONE call and cut up here rather than asked for a
 * file at a time: a branch's worth of work is hundreds of files, and that many
 * subprocesses is the difference between a view that opens and one that hangs.
 *
 * A body starts at a line that begins `diff --git ` and nowhere else: every line of a
 * hunk starts with a space, `+`, `-` or a backslash. The path is NOT read back from that
 * line, since a quoted name and an unquoted one holding a space cannot be told apart
 * there; the entry's own header is built instead ({@link patchHeaderOf}) and looked up.
 */
function splitPatch(patch: string): Map<string, string> {
  const bodies = new Map<string, string>();
  const marker = '\ndiff --git ';
  const text = `\n${patch}`;
  let start = text.indexOf(marker);
  while (start !== -1) {
    const next = text.indexOf(marker, start + 1);
    const body = text.slice(start + 1, next === -1 ? undefined : next);
    const eol = body.indexOf('\n');
    bodies.set(eol === -1 ? body : body.slice(0, eol), body);
    start = next;
  }
  return bodies;
}

/**
 * How many lines one file's diff adds and removes.
 *
 * Counted from the BODY rather than asked of `git diff --numstat`, and that is a
 * choice with two reasons rather than a shortcut. The body is already in hand
 * for every file — `parseRawDiff` pairs it with its entry — so this
 * costs no fourth subprocess. And numstat renders a RENAME as
 * `old.txt => new.txt` (or the `dir/{a => b}.txt` brace form), which would have
 * to be parsed back into the single path `--name-status` reports before the two
 * lists could be joined at all; counting sidesteps a match that has a wrong
 * answer available.
 *
 * It must be given the RAW body, never {@link boundedDiff}'s: that one truncates
 * at {@link MAX_DIFF_LINES}, so a capped file would report the count of the part
 * that survived and quietly under-state a large change — the figure a reader
 * most wants to be true.
 *
 * A missing body answers null, which is "not measured" rather than zero. So does a BINARY
 * one: git writes `Binary files a/x and b/x differ` (or a `GIT binary patch`) and no hunk,
 * and counting that as `+0 −0` would be a confident figure about a file that certainly
 * changed. A body with no hunk and no such line is a change of mode, a rename or an empty
 * file, which adds and removes no lines, so it counts as zero.
 *
 * Only the lines AFTER the first hunk header are content. The lines before it are the file
 * header (`---`, `+++`, mode and rename lines), and a prefix test over the whole body would
 * drop a removed `-- comment` (it reads `--- comment`) and an added `++n`.
 */
export function countDiffLines(diff: string | null): {
  added: number | null;
  removed: number | null;
} {
  if (diff === null || /^(Binary files |GIT binary patch$)/m.test(diff)) {
    return { added: null, removed: null };
  }
  const firstHunk = diff.search(/^@@/m);
  if (firstHunk === -1) {
    return { added: 0, removed: 0 };
  }
  let added = 0;
  let removed = 0;
  for (const line of diff.slice(firstHunk).split('\n')) {
    if (line.startsWith('+')) {
      added += 1;
    } else if (line.startsWith('-')) {
      removed += 1;
    }
  }
  return { added, removed };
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
): Promise<boolean> {
  const ancestry = (older: string, newer: string): Promise<number | null> =>
    gitExitCode(dir, ['merge-base', '--is-ancestor', older, newer], config);
  const tips = [
    `refs/remotes/origin/${headRefName}`,
    ...(headRefOid === undefined ? [] : [headRefOid]),
  ];
  for (const tip of tips) {
    if (
      (await ancestry('HEAD', tip)) === 0 ||
      (await ancestry(tip, 'HEAD')) === 0
    ) {
      const base = `refs/remotes/origin/${baseRefName}`;
      return (await ancestry('HEAD', base)) === EXIT_NO;
    }
  }
  return false;
}

/**
 * The pull request a folder is on, among those of its own repository: the one
 * whose head branch it has checked out, else one whose head commit it sits at.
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
  if (pullRequests.length === 0) {
    return null;
  }
  const origin = await originRepository(dir, config);
  const own = pullRequests.filter(
    ({ repository }) => repository.toLowerCase() === origin,
  );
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
  // `origin/HEAD` names the branch it points at (`origin/master`), which is the
  // word a reader recognises; a ref that will not abbreviate keeps its own.
  const name = (
    await git(dir, ['rev-parse', '--abbrev-ref', remote], config)
  )?.trim();
  return {
    sha: shared,
    ref: name || remote.replace(/^refs\/remotes\//, ''),
  };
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
 * reduced to what is uncommitted. `pullRequests` are the thread's open ones; see
 * `upstreamBaseSince`.
 *
 * At most {@link FOLDER_READS_AT_ONCE} folders are read at once, whoever asks:
 * a thread with a dozen work folders asks for all of them together, and each
 * read walks its whole tree.
 */
export function readChangesSince(
  dir: string,
  sha: string,
  workFolder = false,
  pullRequests: readonly ChangesPullRequest[] = [],
): Promise<GitChanges> {
  return folderReads(() => readChanges(dir, sha, workFolder, pullRequests));
}

const FOLDER_READS_AT_ONCE = 2;
const folderReads = createLimit(FOLDER_READS_AT_ONCE);

async function readChanges(
  dir: string,
  sha: string,
  workFolder: boolean,
  pullRequests: readonly ChangesPullRequest[],
): Promise<GitChanges> {
  const unreadable = (unavailableReason: string): GitChanges => ({
    changes: [],
    truncated: false,
    unavailableReason,
    movedOffStart: false,
    upstreamBase: null,
    baseSha: null,
    pullRequest: null,
  });
  const repository = await openRepository(dir);
  if (repository === 'unsafe') {
    return unreadable('git could not read this folder’s changes.');
  }
  if (repository === 'not-repo') {
    return unreadable('Not a git repository.');
  }
  const { config } = repository;
  // Asked BEFORE the diff, because the sentence differs and the difference
  // matters: a commit git cannot resolve is a rewritten history (a rebase, a
  // reset, a re-cloned checkout), where an empty diff would read as "nothing has
  // changed" about a tree that may have changed entirely.
  const relation = await baseRelation(dir, sha, config);
  if (relation === null) {
    return unreadable('git could not read this folder’s changes.');
  }
  if (relation === 'missing') {
    return unreadable(
      'The commit this chat started at is no longer in this checkout — its history was rewritten or the folder was replaced.',
    );
  }
  // Whether the checkout still DESCENDS from that commit. When it does not — a
  // branch switched, a pull request checked out for review — diffing the tree
  // against the start commit lists every file that differs between two
  // branches, none of which this chat touched: REPORTED as "500 files that were
  // not changed at all" on a review chat that had checked out the PR it was
  // reviewing. Measured against HEAD instead, the list is what is uncommitted
  // NOW, and `movedOffStart` lets the view say why.
  const descends = relation === 'descends';
  const forkPoint =
    !descends && workFolder
      ? (await git(dir, ['merge-base', sha, 'HEAD'], config))?.trim() || null
      : null;
  // A checkout that PULLED still descends — see `upstreamBaseSince`. A work
  // folder cut from a freshly fetched remote branch is past its fork point the
  // same way, so what upstream gained since is left out of it too.
  const onPullRequest =
    descends || forkPoint !== null
      ? await folderPullRequest(dir, pullRequests, config)
      : null;
  const upstreamBase = descends
    ? await upstreamBaseSince(dir, sha, config, onPullRequest)
    : forkPoint !== null
      ? await upstreamBaseSince(dir, forkPoint, config, onPullRequest)
      : null;
  const base = upstreamBase?.sha ?? (descends ? sha : (forkPoint ?? 'HEAD'));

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
    return {
      changes: [],
      truncated: false,
      unavailableReason: 'git could not read this folder’s changes.',
      movedOffStart: false,
      upstreamBase: null,
      baseSha: null,
      pullRequest: null,
    };
  }

  const changes: GitChange[] = [];
  for (const { letter, path, oldPath, body } of tracked) {
    changes.push({
      path,
      status: statusOf(letter),
      oldPath,
      diff: boundedDiff(body),
      // From the RAW body, ahead of the cap — see `countDiffLines`.
      ...countDiffLines(body),
    });
  }

  // Every path is repo-root-relative now, so the bodies must be read FROM the
  // repo root — `dir` may be a subdirectory of it.
  const { root } = repository;
  // In PARALLEL: each is an independent process spawn, and serialised they add a
  // fixed stall to every open of this view — the same reason the three reads
  // above share one `Promise.all`, and the one `splitPatch` gives for taking the
  // tracked diff in a single call.
  const [bodyList, lineCounts] = await Promise.all([
    Promise.all(
      untracked
        .slice(0, MAX_UNTRACKED_BODIES)
        .map((path): Promise<string | null> =>
          // `--no-index` against the empty device is the read-only way to
          // render a new file as an addition; `git add -N` would do it by
          // writing to the user's index, which this view may not do.
          // Under the same config: a new file matching a `.gitattributes`
          // filter line runs that filter here too — measured.
          git(
            root,
            ['diff', ...SAFE_DIFF, '--no-index', '--', '/dev/null', path],
            config,
            true,
          ),
        ),
    ),
    countUntrackedLines(root, untracked, UNTRACKED_COUNT_LIMITS),
  ]);
  for (const [index, path] of untracked.entries()) {
    const added = lineCounts[index] ?? null;
    changes.push({
      path,
      status: 'untracked',
      oldPath: null,
      diff: boundedDiff(bodyList[index] ?? null),
      added,
      removed: added === null ? null : 0,
    });
  }

  const isKeyFile = keyFilesOf(root);
  for (const change of changes) {
    if (
      [change.path, change.oldPath].some(
        (path) => path !== null && isKeyFile(join(root, path)),
      )
    ) {
      change.diff = null;
    }
  }

  changes.sort((a, b) => a.path.localeCompare(b.path));
  return {
    changes: await mapLimited(
      changes.slice(0, MAX_CHANGES),
      UNTRACKED_READ_CONCURRENCY,
      (change) => withFileStamp(root, change),
    ),
    truncated: changes.length > MAX_CHANGES,
    unavailableReason: null,
    movedOffStart: !descends && forkPoint === null,
    upstreamBase,
    baseSha,
    pullRequest:
      onPullRequest === null
        ? null
        : {
            repository: onPullRequest.repository,
            headRefName: onPullRequest.headRefName,
          },
  };
}

async function withFileStamp(
  root: string,
  change: GitChange,
): Promise<GitChange> {
  if (change.diff !== null) {
    return change;
  }
  try {
    const { size, mtimeMs } = await lstat(join(root, change.path));
    return { ...change, stamp: `${size}:${mtimeMs}` };
  } catch {
    return change;
  }
}

const TRACKED_DIFF = ['diff', ...SAFE_DIFF, IGNORE_SUBMODULE_WORKTREES];

/**
 * The prefixes the headers are matched against ({@link patchHeaderOf}), asked for rather than
 * left to `diff.noprefix` and `diff.mnemonicPrefix`, which would rename them to nothing or to
 * `c/` and `w/` and leave every file without its diff.
 */
const PATCH_PREFIXES = ['--src-prefix=a/', '--dst-prefix=b/'];

type TrackedChange = ChangeEntry & { body: string | null };

/** Whether a git call failed because its output passed {@link DIFF_MAX_BYTES}. */
function overflowed(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
  );
}

/** The raw list and the patch of `base` against the tree, whole or of `only` some files. */
async function trackedPatch(
  dir: string,
  base: string,
  config: readonly string[],
  only: readonly ChangeEntry[] = [],
  timeout = DIFF_TIMEOUT_MS,
): Promise<string | 'too-large' | null> {
  const paths = only.flatMap(({ path, oldPath }) => [
    `:(top,literal)${path}`,
    ...(oldPath === null ? [] : [`:(top,literal)${oldPath}`]),
  ]);
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        ...config,
        ...TRACKED_DIFF,
        '-z',
        '--raw',
        '-p',
        ...PATCH_PREFIXES,
        base,
        ...(paths.length === 0 ? [] : ['--', ...paths]),
      ],
      { cwd: dir, env: gitReadEnv(), timeout, maxBuffer: DIFF_MAX_BYTES },
    );
    return stdout;
  } catch (error) {
    return overflowed(error) ? 'too-large' : null;
  }
}

/** How long finding the files too large to read may take, over every call it makes. */
const SPLIT_BUDGET_MS = 20_000;

/**
 * The bodies of `entries` when all of them together are too much for one call:
 * halves are read apart until the file that overflows stands alone and goes
 * without its body. Halving finds a file whose size is in one long line, which a
 * count of lines would not.
 */
async function bodiesInParts(
  dir: string,
  base: string,
  config: readonly string[],
  entries: readonly ChangeEntry[],
  deadline: number,
): Promise<TrackedChange[]> {
  const without = (): TrackedChange[] =>
    entries.map((entry) => ({ ...entry, body: null }));
  const left = deadline - Date.now();
  if (entries.length === 0 || left <= 0) {
    return without();
  }
  const patch = await trackedPatch(dir, base, config, entries, left);
  if (patch === null || (patch === 'too-large' && entries.length === 1)) {
    return without();
  }
  if (patch !== 'too-large') {
    const read = new Map(
      parseRawDiff(patch).map((change) => [change.path, change.body]),
    );
    return entries.map((entry) => ({
      ...entry,
      body: read.get(entry.path) ?? null,
    }));
  }
  const middle = Math.ceil(entries.length / 2);
  return [
    ...(await bodiesInParts(
      dir,
      base,
      config,
      entries.slice(0, middle),
      deadline,
    )),
    ...(await bodiesInParts(
      dir,
      base,
      config,
      entries.slice(middle),
      deadline,
    )),
  ];
}

/**
 * The tracked half of a folder's changes against `base`, from ONE `git diff`:
 * it walks the whole tree, so asking once for the names and again for the
 * bodies read the folder twice.
 *
 * When that call fails the names are asked for alone, and null means even that
 * failed. When it failed for being too large, the files that fit are then read
 * in parts ({@link bodiesInParts}); only the files the list shows are, since
 * the rest are cut from it anyway.
 */
async function readTrackedChanges(
  dir: string,
  base: string,
  config: readonly string[],
): Promise<TrackedChange[] | null> {
  const whole = await trackedPatch(dir, base, config);
  if (whole !== null && whole !== 'too-large') {
    return parseRawDiff(whole);
  }
  const names = await git(
    dir,
    [...TRACKED_DIFF, '-z', '--name-status', base],
    config,
  );
  if (names === null) {
    return null;
  }
  const entries = parseChangeList(names);
  if (whole === null) {
    return entries.map((entry) => ({ ...entry, body: null }));
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return [
    ...(await bodiesInParts(
      dir,
      base,
      config,
      entries.slice(0, MAX_CHANGES),
      Date.now() + SPLIT_BUDGET_MS,
    )),
    ...entries.slice(MAX_CHANGES).map((entry) => ({ ...entry, body: null })),
  ];
}

/**
 * `-z --raw -p` prints one record per file, a second NUL, then the patch (its lines still end
 * in newlines and its headers still quote a name that needs it). Each entry takes the body
 * whose header is its own; one with none, or whose header differs from the one built for it,
 * has no body, which reads as "not measured" and never as another file's lines.
 */
function parseRawDiff(output: string): TrackedChange[] {
  const boundary = output.indexOf('\0\0');
  const bodies = splitPatch(boundary === -1 ? '' : output.slice(boundary + 2));
  const list = boundary === -1 ? output : output.slice(0, boundary);
  return parseChangeList(list).map((entry) => ({
    ...entry,
    body: bodies.get(patchHeaderOf(entry)) ?? null,
  }));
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
