import { execFile } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { app } from 'electron';

import type {
  TaskWorktreeSettleResult,
  WorktreeRemoval,
} from '../shared/contracts';
import type { WorkOwner } from './code-account-env';
import { gitFailureLine } from './git-failure';
import {
  gitReadEnv,
  IGNORE_SUBMODULE_WORKTREES,
  readSafeConfig,
  SAFE_CONFIG,
} from './git-safe-config';
import { settingsFileMark } from './settings-file-mark';
import { isTriggerStart } from './trigger-conductor';
import { serverBaseOf } from './worktree-base';
import { copyWorktreeIncludeFiles, type WorktreeLog } from './worktree-include';
import { addFullCopy, clearUnfinishedCopy } from './worktree-lfs';
import { readWorktreeEntries } from './worktree-list';

const execFileAsync = promisify(execFile);

/*
 * Every git call here is made under `git-safe-config.ts`'s config. The dirty
 * check — the one call that reads the working tree because a worktree is being
 * LOOKED at, from the reaper and the board with nobody pressing anything — adds
 * the per-repository filter overrides (`readSafeConfig`). The rest either read
 * refs and the worktree list alone, where no filter can run, or are the
 * checkout and the rescue commit, which keep the repository's filters and
 * hooks exactly as the user's own terminal would (see `readSafeConfig`, and
 * `commitUnfinishedWork` for the hooks).
 */

/** Paths are names, whatever they are spelled with. */
const LITERAL = ['--literal-pathspecs'];

/** Long enough for a worktree checkout of a large repository. */
const GIT_TIMEOUT_MS = 120_000;

/** One task worktree this app created, as the registry records it. */
export interface TaskWorktreeRecord {
  taskId: string;
  path: string;
  branch: string;
  /** The repository the worktree was cut from — what `git worktree` is run in. */
  folder: string;
  createdAt: string;
  /** Why it outlived its finished card, as the last attempt to collect it found. */
  kept?: string;
}

/** The worktree of one scheduled fire, or of one chat a message started (`isTriggerStart`), keyed by the fire rather than a task. */
export interface FireWorktreeRecord {
  owner: 'schedule-fire';
  fireId: string;
  scheduleId: string;
  path: string;
  branch: string;
  folder: string;
  createdAt: string;
}

/** The folder of a chat another Geniro of the user's started here. */
export interface ChatWorktreeRecord {
  owner: 'chat';
  runId: string;
  path: string;
  branch: string;
  folder: string;
  createdAt: string;
  /** Files of settings and keys laid into it beside the code: no commit made here takes them, whatever git ignores by then. */
  settingsFiles?: string[];
  /** By path, the {@link settingsFileMark} of each as it was laid. One without a mark is taken for changed. */
  settingsMarks?: Record<string, string>;
}

export type WorktreeRecord =
  TaskWorktreeRecord | FireWorktreeRecord | ChatWorktreeRecord;

/** Which of these the daemon says are over; null when it could not say, and then nothing is collected. */
export type FinishedOracle = (
  ids: string[],
) => Promise<ReadonlySet<string> | null>;

type OwnerKind = 'task' | 'schedule-fire' | 'chat';

/** Who says, for each kind of owner, that its work is over. A kind without one is kept. */
export type FinishedOracles = Partial<Record<OwnerKind, FinishedOracle>>;

interface OwnerWords {
  unasked: string;
  open: string;
  rescue: string;
}

const OWNER_WORDS: Record<OwnerKind, OwnerWords> = {
  task: {
    unasked: 'the app could not ask whether its card is finished',
    open: 'its card is still open — finish or delete the card first',
    rescue: 'task',
  },
  'schedule-fire': {
    unasked: 'the app could not ask whether its scheduled run is finished',
    open: 'its scheduled run is still working',
    rescue: 'scheduled run',
  },
  chat: {
    unasked: 'the app could not ask whether its chat is over',
    open: 'its chat is still open — archive or delete the chat first',
    rescue: 'chat',
  },
};

/** A chat a message started has its copy under a fire's record. */
const MESSAGE_WORDS: OwnerWords = {
  unasked: 'the app could not ask whether its chat is finished',
  open: 'its chat still works there — archive or delete the chat first',
  rescue: 'chat',
};

function wordsOf(record: WorktreeRecord): OwnerWords {
  return isFireRecord(record) && isTriggerStart(record.fireId)
    ? MESSAGE_WORDS
    : OWNER_WORDS[ownerOf(record).kind];
}

function ownerOf(record: WorktreeRecord): { kind: OwnerKind; id: string } {
  if (!('owner' in record)) {
    return { kind: 'task', id: record.taskId };
  }
  return record.owner === 'chat'
    ? { kind: 'chat', id: record.runId }
    : { kind: 'schedule-fire', id: record.fireId };
}

function isFireRecord(record: WorktreeRecord): record is FireWorktreeRecord {
  return ownerOf(record).kind === 'schedule-fire';
}

export interface TaskWorktreeInput {
  taskId: string;
  folder: string;
  /** Whose work it is, where `taskId` is no card. */
  owner?: WorkOwner;
}

export interface PreparedWorktree {
  path: string;
  /** Null when the folder is in no repository and the run works in it directly. */
  branch: string | null;
  /**
   * True when this was the task's own worktree, already standing, handed back
   * as it was — see `prepareWorktree`, and why a refused start must then leave
   * it alone.
   */
  reused: boolean;
}

/**
 * The branch an agent works a task on.
 *
 * Derived from the task's ID rather than its title: a title is the user's own
 * text, so a ref name made from one has to answer for every character git
 * refuses and for two cards that happen to share a title. The id is already
 * unique and already a safe ref.
 */
export function taskBranchName(taskId: string): string {
  return `geniro/task-${taskId}`;
}

/**
 * The directory under userData every task worktree is made in.
 *
 * TWIN: `TASK_WORKTREES_DIR_NAME` in
 * `apps/daemon/src/v1/tasks/utils/task-worktree.ts`, where the daemon finds a
 * card's worktree to run it in. Change one and change the other.
 */
export const WORKTREES_DIR_NAME = 'worktrees';

export function worktreesRoot(): string {
  return join(app.getPath('userData'), WORKTREES_DIR_NAME);
}

function registryPath(): string {
  return join(app.getPath('userData'), 'worktrees.json');
}

/**
 * Every worktree this app has created and not yet removed.
 *
 * A file rather than memory, for `child-journal.ts`'s reason: a SIGKILLed or
 * force-quit app never runs its cleanup, and the next launch is the only thing
 * left that can. An unreadable or malformed registry reads as EMPTY — the
 * reaper then removes nothing, which is the safe direction, since the only
 * thing the registry authorizes is a delete.
 */
function readAllRows(): WorktreeRecord[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(registryPath(), 'utf8'));
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((row): row is WorktreeRecord => {
      if (typeof row !== 'object' || row === null) {
        return false;
      }
      const record = row as Record<string, unknown>;
      if (
        typeof record.path !== 'string' ||
        typeof record.branch !== 'string' ||
        typeof record.folder !== 'string'
      ) {
        return false;
      }
      switch (record.owner) {
        case 'schedule-fire':
          return (
            typeof record.fireId === 'string' &&
            typeof record.scheduleId === 'string'
          );
        case 'chat':
          return (
            typeof record.runId === 'string' &&
            (record.settingsFiles === undefined ||
              Array.isArray(record.settingsFiles))
          );
        default:
          return (
            record.owner === undefined && typeof record.taskId === 'string'
          );
      }
    });
  } catch {
    return [];
  }
}

/** The task worktrees; a fire's row is never among them. */
export function readRegistry(): TaskWorktreeRecord[] {
  return readAllRows().filter(
    (row): row is TaskWorktreeRecord => ownerOf(row).kind === 'task',
  );
}

/** The scheduled fires' worktrees; a task's row is never among them. */
export function readFireRegistry(): FireWorktreeRecord[] {
  return readAllRows().filter(isFireRecord);
}

const keptListeners = new Set<() => void>();

/** Heard whenever what {@link readKeptReasons} answers has changed, whoever collected. */
export function onKeptReasonsChanged(listener: () => void): () => void {
  keptListeners.add(listener);
  return () => keptListeners.delete(listener);
}

function writeRegistry(rows: WorktreeRecord[]): void {
  const before = JSON.stringify(readKeptReasons());
  const path = registryPath();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(rows, null, 2), 'utf8');
  renameSync(tmp, path);
  if (JSON.stringify(readKeptReasons()) !== before) {
    for (const listener of keptListeners) {
      listener();
    }
  }
}

function remember(record: WorktreeRecord): void {
  writeRegistry([
    ...readAllRows().filter((row) => row.path !== record.path),
    record,
  ]);
}

function forget(path: string): void {
  writeRegistry(readAllRows().filter((row) => row.path !== path));
}

/**
 * Whether a path sits strictly under the directory this app owns.
 *
 * The registry is a plain JSON file, and it is the ONLY thing that authorizes
 * the recursive delete below — so a row whose `path` names somewhere else,
 * however it came to (a corrupted file, a hand edit, a build with a different
 * layout), would point that delete at whatever it named. Bounding the sink is
 * what makes the delete safe by construction rather than by what the file says.
 *
 * Segment-wise rather than a bare `startsWith`, which would admit a sibling
 * directory whose name merely begins with the root's. The daemon states the
 * same predicate in `v1/agents/utils/path-within.ts`; it is restated here
 * because Electron main imports no daemon source — doing so would pull the
 * Nest graph into the main bundle.
 */
function isInsideWorktreesRoot(path: string): boolean {
  const target = resolve(path);
  // Exactly ONE segment under the root, which is what a legitimate row is:
  // `join(worktreesRoot(), taskId)` where the id is a single path-safe segment
  // (`taskIdSchema`). A prefix test admits `<root>/link/inner`, and `resolve`
  // is purely lexical — so with `<root>/link` a symlink, the recursive delete
  // followed it out of the root and removed the real target. One segment
  // leaves no intermediate component there is anything to symlink.
  return (
    dirname(target) === resolve(worktreesRoot()) && basename(target) !== ''
  );
}

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', [...SAFE_CONFIG, ...args], {
    cwd,
    timeout: GIT_TIMEOUT_MS,
  });
}

/** What the last caller queued on each worktree directory is still doing. */
const worktreeTurns = new Map<string, Promise<unknown>>();

/**
 * Run `action` once the callers before it are done with the worktree at `path`.
 *
 * Every open client asks for the same finished card's collection, and a Run
 * press can meet one half way. A second caller that looks while the first is
 * deleting reads the missing files as changes and commits their deletion onto
 * the task's branch, or hands an agent a folder about to go. What decides the
 * action (the registry row, the daemon's word) is therefore read inside it.
 */
async function inWorktreeTurn<T>(
  path: string,
  action: () => Promise<T>,
): Promise<T> {
  const turn = (worktreeTurns.get(path) ?? Promise.resolve()).then(action);
  const over = turn.then(
    () => undefined,
    () => undefined,
  );
  worktreeTurns.set(path, over);
  try {
    return await turn;
  } finally {
    if (worktreeTurns.get(path) === over) {
      worktreeTurns.delete(path);
    }
  }
}

/**
 * Take one worktree down and stop recording it, or answer why it still stands.
 * Git looks again right before it deletes, so a file written after the caller
 * looked keeps the whole folder; what git refuses is never forced, since
 * forcing skips that look. The branch is left behind.
 */
async function removeWorktree(record: WorktreeRecord): Promise<string | null> {
  if (!isInsideWorktreesRoot(record.path)) {
    // Drop the row so it stops being offered to this function, and delete
    // nothing: a path outside the worktrees directory is not this app's to
    // remove, whatever the registry claims.
    forget(record.path);
    return NOT_DELETED;
  }
  // The setting is named, because the user's own may hide untracked files from git's check.
  const refusal = await git(record.folder, [
    '-c',
    'status.showUntrackedFiles=normal',
    'worktree',
    'remove',
    '--',
    record.path,
  ]).then(
    () => null,
    (error: unknown) => gitRefusal(error),
  );
  if (existsSync(record.path)) {
    return (await isDirty(record.path)) === false
      ? (refusal ?? NOT_DELETED)
      : CHANGED_MEANWHILE;
  }
  forget(record.path);
  return null;
}

/**
 * Whether anything in a worktree is unsaved.
 *
 * Null means UNCONFIRMABLE — git is missing, the directory is not a worktree,
 * the command failed. Every caller reads null as "assume there is work here",
 * because the alternative is deleting on a question nobody could answer.
 */
async function isDirty(path: string): Promise<boolean | null> {
  const config = await readSafeConfig(path, GIT_TIMEOUT_MS);
  if (config === null) {
    return null;
  }
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        ...config,
        'status',
        '--porcelain',
        // Named, because the user's `status.showUntrackedFiles=no` would
        // otherwise hide the only copy of every new file.
        '--untracked-files=normal',
        IGNORE_SUBMODULE_WORKTREES,
      ],
      {
        cwd: path,
        env: gitReadEnv(),
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: 1024 * 1024,
      },
    );
    if (stdout.trim() !== '') {
      return true;
    }
    // The status above does not look INSIDE another repository (that look runs
    // its own config), so a clean answer says nothing about work in one. A
    // worktree holding one is unconfirmable, which every caller reads as
    // "keep it".
    return (await holdsAnotherRepository(path)) === false ? false : null;
  } catch {
    return null;
  }
}

/**
 * Whether this worktree holds a git repository of its own inside it: a
 * checked-out submodule, or one somebody cloned or started there, bare or not,
 * in a gitignored folder too. Removing the worktree deletes it with its
 * commits, and no commit here saves them, since git records a link at most.
 * Null when that cannot be told.
 *
 * EVERY one counts, a package manager's clone included, and only a person may
 * remove such a worktree's folder. Nothing on this disk proves that its commits
 * exist elsewhere: a tag may be local, `origin/x` may name a branch the remote
 * has deleted, and a mirror may have been pushed to.
 *
 * Looked for on DISK: the worktree's own git says nothing of a repository
 * started in a folder it already tracks. A submodule's git directory may
 * outlive its checkout, so that one is asked for too; one never initialised has
 * neither.
 */
async function holdsAnotherRepository(path: string): Promise<boolean | null> {
  const modulesPath = await gitStdoutIn(path)([
    'rev-parse',
    '--git-path',
    'modules',
  ]);
  if (modulesPath === null) {
    return null;
  }
  try {
    const modules = resolve(path, modulesPath.trim());
    if (existsSync(modules) && readdirSync(modules).length > 0) {
      return true;
    }
    const { stdout } = await execFileAsync(
      '/usr/bin/find',
      [
        ...['.', '-mindepth', '2'],
        ...['(', '-name', '.git', '-o', '-name', 'objects', ')'],
        '-print0',
      ],
      { cwd: path, timeout: GIT_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
    );
    return stdout
      .split('\0')
      .filter((entry) => entry !== '')
      .map((entry) => join(path, entry))
      .some((found) =>
        basename(found) === '.git'
          ? !leadsNowhere(found)
          : isGitDirectory(dirname(found)),
      );
  } catch {
    return null;
  }
}

/**
 * Whether a `.git` is a FILE naming a directory that is not there, as some
 * published packages carry: a leftover of a repository, not one.
 */
function leadsNowhere(dotGit: string): boolean {
  if (!statSync(dotGit).isFile()) {
    return false;
  }
  const target = /^gitdir: (.+)/.exec(readFileSync(dotGit, 'utf8'))?.[1];
  return (
    target === undefined ||
    !existsSync(resolve(dirname(dotGit), target.trimEnd()))
  );
}

/** Where a worktree's HEAD stands, as far as collecting it is concerned. */
type HeadState =
  /** On the task's own branch with nothing half-done — the collectable state. */
  | 'task-branch'
  /** On some OTHER branch: its commits are on that branch, not lost. */
  | 'other-branch'
  /** Detached: commits made here may be reachable from HEAD alone. */
  | 'detached'
  /** A merge, rebase, cherry-pick or revert is stopped half way. */
  | 'in-progress';

/**
 * The markers git leaves while an operation is stopped half way. Asked for
 * through `--git-path` rather than joined onto `.git`: in a linked worktree
 * `.git` is a FILE and the markers live under `<common>/worktrees/<id>`.
 */
const OPERATION_MARKERS = [
  'rebase-merge',
  'rebase-apply',
  'MERGE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
];

/**
 * Where this worktree's HEAD is, and whether an operation is stopped in it —
 * or null when git cannot say, which every caller reads as "keep it".
 *
 * Collecting a worktree ends in `git worktree remove`, which deletes
 * whatever HEAD alone holds, and the rescue commit before it lands on whatever
 * HEAD names. So "the agent's work is on the task's branch" — the whole
 * justification for removing a worktree — is only true on the task's own
 * branch with nothing half-done: an agent that detached HEAD to rebase or
 * bisect has commits reachable from HEAD and nowhere else, and `git add -A` +
 * `commit` in the middle of a conflicted merge CONCLUDES it, conflict markers
 * committed.
 *
 * `symbolic-ref -q` exits 1 on a detached HEAD and 128 on anything it cannot
 * read, and the two are different answers: the first is a state, the second is
 * no answer at all.
 */
async function readHeadState(
  path: string,
  branch: string,
): Promise<HeadState | null> {
  let markers: string[];
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        ...SAFE_CONFIG,
        'rev-parse',
        ...OPERATION_MARKERS.flatMap((marker) => ['--git-path', marker]),
      ],
      { cwd: path, timeout: GIT_TIMEOUT_MS },
    );
    markers = stdout.split('\n').filter((line) => line.trim() !== '');
  } catch {
    return null;
  }
  if (markers.length !== OPERATION_MARKERS.length) {
    return null;
  }
  if (markers.some((marker) => existsSync(resolve(path, marker.trim())))) {
    return 'in-progress';
  }
  try {
    const { stdout } = await execFileAsync(
      'git',
      [...SAFE_CONFIG, 'symbolic-ref', '-q', 'HEAD'],
      { cwd: path, timeout: GIT_TIMEOUT_MS },
    );
    return stdout.trim() === `refs/heads/${branch}`
      ? 'task-branch'
      : 'other-branch';
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;
    return code === 1 ? 'detached' : null;
  }
}

/** Whether the repository already holds this task's branch. */
async function branchExists(folder: string, branch: string): Promise<boolean> {
  try {
    await execFileAsync(
      'git',
      [
        ...SAFE_CONFIG,
        'rev-parse',
        '--verify',
        '--quiet',
        `refs/heads/${branch}`,
      ],
      { cwd: folder, timeout: GIT_TIMEOUT_MS },
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * The branch checked out at `path`, when git lists it as a worktree of
 * `folder`.
 *
 * Null for a detached HEAD, a path git does not list, and any failure: each
 * sends the caller down the path that refuses a directory it cannot account
 * for rather than the one that continues in it.
 */
async function branchCheckedOutAt(
  folder: string,
  path: string,
): Promise<string | null> {
  const entries = await readWorktreeEntries(gitStdoutIn(folder));
  const ref = entries?.find((entry) => entry.path === path)?.branch;
  return ref?.replace(/^refs\/heads\//, '') ?? null;
}

/** A git runner for {@link readWorktreeEntries}, null on any failure. */
function gitStdoutIn(
  folder: string,
): (args: string[]) => Promise<string | null> {
  return (args) =>
    execFileAsync('git', [...SAFE_CONFIG, ...args], {
      cwd: folder,
      env: gitReadEnv(),
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
    }).then(
      ({ stdout }) => stdout,
      () => null,
    );
}

/**
 * Let go of this task's branch where a worktree whose DIRECTORY IS GONE still
 * holds it — or `worktree add` refuses with "'<branch>' is already used by
 * worktree at …" and the card can never run again.
 *
 * The ordinary way to get here: another copy of the app (a dev build on its
 * own userData, a throwaway profile) cut this task's worktree somewhere else
 * and that directory was deleted without `git worktree remove`. git still
 * records it and marks it `prunable`.
 *
 * Only that one registration is dropped, and only when git calls it prunable
 * AND the path is missing here too — so there is nothing on disk to lose. A
 * live checkout of the branch elsewhere is left alone, and the add then fails
 * naming it. A locked one is never `prunable`.
 */
async function releaseBranchFromMissingWorktree(
  folder: string,
  branch: string,
): Promise<void> {
  // Null is unanswerable: leave it to the add, whose own refusal says what is
  // wrong.
  const entries = (await readWorktreeEntries(gitStdoutIn(folder))) ?? [];
  for (const entry of entries) {
    if (
      entry.branch === `refs/heads/${branch}` &&
      entry.prunable &&
      !existsSync(entry.path)
    ) {
      await git(folder, ['worktree', 'remove', '--force', '--', entry.path]);
    }
  }
}

/** Checks out `branch` at `path`: one that stands as it is, a new one from the base `serverBaseOf` names. */
async function addWorktree(
  folder: string,
  {
    path,
    branch,
    reuseBranch,
    log,
    owner,
  }: {
    path: string;
    branch: string;
    reuseBranch: boolean;
    log: WorktreeLog;
    owner: WorkOwner;
  },
): Promise<void> {
  if (reuseBranch) {
    await addFullCopy(folder, path, [path, branch], log);
    return;
  }
  const base = await serverBaseOf(folder, log, owner);
  await addFullCopy(
    folder,
    path,
    ['-b', branch, path, ...(base === null ? [] : [base])],
    log,
  );
}

/**
 * Make the worktree and branch a task's agent will work in — or hand back the
 * one this task already has.
 *
 * Every argument travels as an argv ENTRY rather than inside a shell string,
 * so a folder or branch name cannot become an argument of its own.
 *
 * Three states a press routinely finds, and none may destroy work:
 *
 * THIS TASK'S OWN WORKTREE, still standing, on the task's branch or, when the
 * registry says it was made for this task, on whatever branch its agent moved
 * to (`branch` then names that one) — the ordinary state since a
 * worktree lives until its card's work is finished (`settleWorktreeForTask`):
 * a card Stop sent back to To do, one whose run failed, one pressed again from
 * review. It is CONTINUED as it stands, uncommitted work included, because that
 * work is this task's and the run being started is its next step — refusing it
 * would turn every re-run of a card whose agent had not committed into "commit
 * or clear them" first. `reused` says so, and a caller whose start is then
 * refused must NOT give it back: another run of this same task may be the
 * reason for the refusal, and be working in it.
 *
 * ANYTHING ELSE in that slot — a directory git does not call this task's, or
 * one somebody made by hand. An EMPTY one is cleared, there being nothing in it
 * to lose. Otherwise it is cleared only when git says it holds nothing; one
 * with uncommitted changes, or one git cannot answer for, refuses the press
 * and says where it is.
 *
 * A LEFTOVER BRANCH with no worktree — the ordinary state once a card's work
 * has been collected, because removing a worktree deliberately keeps its
 * branch. `-b` refuses to create a branch that exists, so the branch is
 * re-used rather than re-created when it is already there.
 *
 * A worktree just MADE then gets the gitignored files the checkout's
 * `.worktreeinclude` lists (`worktree-include.ts`); a reused one keeps its own.
 *
 * A folder in no repository has nothing to cut a worktree from: the run works
 * in that folder itself, with no branch, and nothing is recorded, so no
 * clean-up ever reaches the user's folder.
 */
export async function prepareWorktree(
  input: TaskWorktreeInput,
  options: PrepareWorktreeOptions = {},
): Promise<PreparedWorktree> {
  return inWorktreeTurn(taskWorktreePath(input.taskId), () =>
    prepareTaskWorktree(input, options),
  );
}

async function prepareTaskWorktree(
  input: TaskWorktreeInput,
  options: PrepareWorktreeOptions,
): Promise<PreparedWorktree> {
  const real = realDirectoryOf(input.folder);
  if (real === null) {
    throw new Error(
      `the folder ${input.folder} does not exist — set this task's folder to the folder it works in (its project's folder is used only when the task names none)`,
    );
  }
  if (!isInRepository(real)) {
    return { path: input.folder, branch: null, reused: false };
  }
  const branch = taskBranchName(input.taskId);
  const path = taskWorktreePath(input.taskId);
  mkdirSync(worktreesRoot(), { recursive: true });
  const existing = readRegistry().find((row) => row.path === path);
  await clearUnfinishedCopy(input.folder, path);

  if (existsSync(path)) {
    const standing = await branchCheckedOutAt(input.folder, path);
    if (
      standing === branch ||
      (standing !== null && existing?.taskId === input.taskId)
    ) {
      remember({
        taskId: input.taskId,
        path,
        branch,
        folder: input.folder,
        createdAt:
          existing !== undefined && existing.createdAt !== ''
            ? existing.createdAt
            : new Date().toISOString(),
      });
      return { path, branch: standing, reused: true };
    }
    if (readdirSync(path).length === 0) {
      rmSync(path, { recursive: true, force: true });
    } else {
      const dirty = await isDirty(path);
      if (dirty !== false) {
        throw new Error(
          dirty === true
            ? `this task's worktree at ${path} has uncommitted changes — commit or clear them before running it again`
            : `a directory already exists at ${path} and git cannot say what is in it — clear it before running this task again`,
        );
      }
      // Clean is not enough to clear it: a detached HEAD may hold commits
      // nothing else reaches, and a stopped merge or rebase is work half done.
      // Another BRANCH is fine — its commits stay on that branch.
      const head = await readHeadState(path, branch);
      if (head !== 'task-branch' && head !== 'other-branch') {
        throw new Error(
          head === null
            ? `a directory already exists at ${path} and git cannot say what is in it — clear it before running this task again`
            : `this task's worktree at ${path} is ${head === 'detached' ? 'on a detached HEAD' : 'in the middle of a merge or rebase'} — finish or clear it before running it again`,
        );
      }
      const standing = await removeWorktree(
        existing ?? {
          taskId: input.taskId,
          path,
          branch,
          folder: input.folder,
          createdAt: '',
        },
      );
      if (standing !== null) {
        throw new Error(
          `this task's worktree at ${path} could not be cleared: ${standing} — clear it before running it again`,
        );
      }
    }
  }

  const reuseBranch = await branchExists(input.folder, branch);
  if (reuseBranch) {
    await releaseBranchFromMissingWorktree(input.folder, branch);
  }
  const log = options.log ?? logToConsole;
  await addWorktree(input.folder, {
    path,
    branch,
    reuseBranch,
    log,
    owner: input.owner ?? { taskId: input.taskId },
  });

  remember({
    taskId: input.taskId,
    path,
    branch,
    folder: input.folder,
    createdAt: new Date().toISOString(),
  });
  // Only a worktree just MADE: a reused one is the agent's, and what it did to
  // these files since is its own work. Never fails the worktree.
  await copyWorktreeIncludeFiles({
    folder: input.folder,
    worktree: path,
    log,
  });
  return { path, branch, reused: false };
}

function taskWorktreePath(taskId: string): string {
  return join(worktreesRoot(), taskId);
}

export interface PreparedFireWorktree extends PreparedWorktree {
  /** The folder the worktree was cut from, which a standing one keeps when its project has another by now. */
  folder: string;
}

/**
 * Where a scheduled fire's worktree stands.
 *
 * TWIN: `scheduleFireFolder` in
 * `apps/daemon/src/v1/tasks/utils/task-worktree.ts`, where the daemon finds a
 * fire's run folder. Change one and change the other.
 */
export function fireWorktreePath(fireId: string): string {
  return join(worktreesRoot(), `sched-${fireId}`);
}

/**
 * Make the worktree and branch one scheduled fire runs in, cut as a card's is
 * — or hand back this fire's own, already standing, so a retried start is
 * idempotent.
 *
 * A branch name that is already taken gets the fire's id appended rather than
 * being continued: a schedule fires at distinct minutes, so a clash is someone
 * else's branch. A folder in no repository is worked in directly, with no
 * branch, and nothing is recorded.
 */
export async function prepareFireWorktree(
  input: {
    fireId: string;
    scheduleId: string;
    folder: string;
    branch: string;
    projectId?: string;
  },
  options: PrepareWorktreeOptions = {},
): Promise<PreparedFireWorktree> {
  const real = realDirectoryOf(input.folder);
  if (real === null) {
    throw new Error(
      `the folder ${input.folder} does not exist — set the project's folder to the folder the agent works in`,
    );
  }
  if (!isInRepository(real)) {
    return {
      path: input.folder,
      branch: null,
      reused: false,
      folder: input.folder,
    };
  }
  const path = fireWorktreePath(input.fireId);
  mkdirSync(worktreesRoot(), { recursive: true });
  const existing = readFireRegistry().find((row) => row.path === path);
  await clearUnfinishedCopy(input.folder, path);

  if (existsSync(path)) {
    if (
      existing !== undefined &&
      (await branchCheckedOutAt(existing.folder, path)) === existing.branch
    ) {
      return {
        path,
        branch: existing.branch,
        reused: true,
        folder: existing.folder,
      };
    }
    if (readdirSync(path).length !== 0) {
      throw new Error(
        `a directory already exists at ${path} and is not this run's worktree — clear it before the run is retried`,
      );
    }
    rmSync(path, { recursive: true, force: true });
  }

  const branch = (await branchExists(input.folder, input.branch))
    ? `${input.branch}-${input.fireId.slice(0, 8)}`
    : input.branch;
  const reuseBranch = await branchExists(input.folder, branch);
  if (reuseBranch) {
    await releaseBranchFromMissingWorktree(input.folder, branch);
  }
  const log = options.log ?? logToConsole;
  await addWorktree(input.folder, {
    path,
    branch,
    reuseBranch,
    log,
    owner: { projectId: input.projectId },
  });
  remember({
    owner: 'schedule-fire',
    fireId: input.fireId,
    scheduleId: input.scheduleId,
    path,
    branch,
    folder: input.folder,
    createdAt: new Date().toISOString(),
  });
  await copyWorktreeIncludeFiles({
    folder: input.folder,
    worktree: path,
    log,
  });
  return { path, branch, reused: false, folder: input.folder };
}

export function chatWorktreePath(runId: string): string {
  return join(worktreesRoot(), `chat-${runId}`);
}

function chatRecordOf(runId: string): ChatWorktreeRecord | undefined {
  return readAllRows().find(
    (row): row is ChatWorktreeRecord =>
      'owner' in row && row.owner === 'chat' && row.runId === runId,
  );
}

/** Set in the repository before a chat's branch is made, and gone once the changes of its start lie in the folder: such a branch alone is never opened. */
function unfinishedKey(branch: string): string {
  return `branch.${branch}.geniroUnfinished`;
}

function isBranchUnfinished(folder: string, branch: string): Promise<boolean> {
  return exitsWell(folder, [
    'config',
    '--local',
    '--get',
    unfinishedKey(branch),
  ]);
}

/** Whether every commit of `ref` is in the history of `commit` too. */
function holdsAllOf(
  folder: string,
  commit: string,
  ref: string,
): Promise<boolean> {
  return exitsWell(folder, ['merge-base', '--is-ancestor', ref, commit]);
}

/** The yes or no git says by its exit code, 1 being no. Any other failure is no answer, and throws. */
async function exitsWell(folder: string, args: string[]): Promise<boolean> {
  try {
    await git(folder, args);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 1) {
      return false;
    }
    throw error;
  }
}

/**
 * The folder a chat another Geniro of the user's starts here works in, cut from
 * the commit it names, with `work` in it as changes not committed. The
 * project's own checkout is not touched. The same chat gets the same folder,
 * and after an archive took it, the same branch with what was left on it.
 */
export async function prepareChatWorktree(
  input: {
    runId: string;
    folder: string;
    head: string;
    work: string | null;
    settingsFiles: readonly string[];
  },
  options: PrepareWorktreeOptions = {},
): Promise<PreparedWorktree> {
  const path = chatWorktreePath(input.runId);
  const log = options.log ?? logToConsole;
  return inWorktreeTurn(path, async () => {
    const branch = `geniro/chat-${input.runId}`;
    await clearUnfinishedCopy(input.folder, path);
    const isUnfinished = await isBranchUnfinished(input.folder, branch);
    const standing = existsSync(path)
      ? await branchCheckedOutAt(input.folder, path)
      : null;
    const known = chatRecordOf(input.runId);
    if (standing !== null && known !== undefined && !isUnfinished) {
      remember({
        ...known,
        settingsFiles: [
          ...new Set([...(known.settingsFiles ?? []), ...input.settingsFiles]),
        ],
      });
      return { path, branch: standing, reused: true };
    }
    if (existsSync(path) && readdirSync(path).length > 0) {
      throw new Error(
        `a folder already exists at ${path}, and nothing says it holds this chat's code whole. Geniro deletes nothing in it: save what you need, remove it, then start again`,
      );
    }
    mkdirSync(worktreesRoot(), { recursive: true });
    const hasBranch = await branchExists(input.folder, branch);
    if (hasBranch) {
      await releaseBranchFromMissingWorktree(input.folder, branch);
    }
    const isNew = !hasBranch || isUnfinished;
    if (!isNew) {
      await addFullCopy(input.folder, path, [path, branch], log);
    } else {
      if (
        hasBranch &&
        !(await holdsAllOf(input.folder, input.head, `refs/heads/${branch}`))
      ) {
        throw new Error(
          `the branch ${branch} is left in ${input.folder} from a start that did not finish, and holds commits this one does not. Rename or delete it, then start again`,
        );
      }
      await git(input.folder, ['config', unfinishedKey(branch), 'true']);
      await addFullCopy(
        input.folder,
        path,
        ['--no-track', hasBranch ? '-B' : '-b', branch, path, input.head],
        log,
      );
      if (input.work !== null) {
        await git(path, ['read-tree', '-m', '-u', input.head, input.work]);
        await git(path, ['reset', '--quiet']);
      }
    }
    remember({
      owner: 'chat',
      runId: input.runId,
      path,
      branch,
      folder: input.folder,
      createdAt: new Date().toISOString(),
      settingsFiles: [...input.settingsFiles],
    });
    if (isNew) {
      await git(input.folder, ['config', '--unset', unfinishedKey(branch)]);
    }
    await copyWorktreeIncludeFiles({
      folder: input.folder,
      worktree: path,
      log,
    });
    return { path, branch, reused: false };
  });
}

/** Notes how the settings files stood that were just laid into a chat's folder. */
export function noteSettingsLaid(
  runId: string,
  marks: Readonly<Record<string, string>>,
): void {
  const record = chatRecordOf(runId);
  if (record !== undefined && Object.keys(marks).length > 0) {
    remember({
      ...record,
      settingsMarks: { ...record.settingsMarks, ...marks },
    });
  }
}

/** The settings files laid there that hold something else by now, or whose first text is not known: no commit takes them, and the computer they came from has not got it. */
function changedSettings(record: WorktreeRecord): string[] {
  if (!('owner' in record) || record.owner !== 'chat') {
    return [];
  }
  return (record.settingsFiles ?? []).filter((path) => {
    const full = join(record.path, path);
    const stands = lstatSync(full, { throwIfNoEntry: false });
    return (
      stands !== undefined &&
      !(
        stands.isFile() &&
        settingsFileMark(readFileSync(full)) === record.settingsMarks?.[path]
      )
    );
  });
}

function changedSettingsWords(paths: readonly string[]): string {
  return `it holds settings files changed there, which no commit keeps: ${paths.join(', ')}`;
}

/** What was laid into a chat's folder beside its code. */
export function chatSettingsFiles(runId: string): readonly string[] {
  return chatRecordOf(runId)?.settingsFiles ?? [];
}

/** When each standing chat folder was made: a chat its daemon has not heard of yet may be about to start in one. */
export function readChatWorktrees(): ReadonlyMap<string, string> {
  return new Map(
    readAllRows().flatMap((row): [string, string][] =>
      'owner' in row && row.owner === 'chat'
        ? [[row.runId, row.createdAt]]
        : [],
    ),
  );
}

/**
 * Judged on the filesystem: git's refusal is translated prose, and its exit
 * code does not tell "not a repository" from its other failures.
 */
function isInRepository(realDir: string): boolean {
  for (let dir = realDir; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git')) || isGitDirectory(dir)) {
      return true;
    }
    if (dirname(dir) === dir) {
      return false;
    }
  }
}

function realDirectoryOf(path: string): string | null {
  try {
    const real = realpathSync(path);
    return statSync(real).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

/** A bare repository, by the entries git itself requires of one. */
function isGitDirectory(dir: string): boolean {
  return (
    existsSync(join(dir, 'HEAD')) &&
    existsSync(join(dir, 'objects')) &&
    existsSync(join(dir, 'refs'))
  );
}

/** How {@link prepareWorktree}'s callers hand it the main-process log. */
export interface PrepareWorktreeOptions {
  log?: WorktreeLog;
}

/** The fallback for a caller with no log of its own. */
const logToConsole: WorktreeLog = (level, message) => {
  if (level === 'warn') {
    console.warn(message);
  }
};

/**
 * Whether git agrees this path is a worktree of that repository, and whether
 * anything in it is unsaved.
 *
 * Null means UNCONFIRMABLE — git is missing, the project folder has been
 * deleted or moved, the command failed. The reaper treats that as "leave it
 * alone", never as "it is gone".
 */
async function inspect(
  record: WorktreeRecord,
): Promise<{ registered: boolean; dirty: boolean } | null> {
  const entries = await readWorktreeEntries(gitStdoutIn(record.folder));
  if (entries === null) {
    return null;
  }
  if (!entries.some((entry) => entry.path === record.path)) {
    return { registered: false, dirty: false };
  }
  return { registered: true, dirty: (await isDirty(record.path)) !== false };
}

/**
 * Collect the worktrees whose card's work is FINISHED, and nothing else.
 *
 * A worktree lives until its card is Done (see `settleWorktreeForTask`), so
 * most of what the registry holds at any moment is LIVE — a card in review
 * whose conversation the user will carry on. This used to remove every clean
 * entry at launch, on the reading that anything still registered was a
 * leftover; that reading ended with collect-on-settle, and kept, it would take
 * the cwd out from under every reviewed conversation at the next restart.
 *
 * Which cards are finished is the DAEMON's answer (`isFinishedTasks`), because both
 * facts it takes — the card's column, and whether its run is still working —
 * are rows this process cannot read. It catches what the board's own
 * collection misses: a run that settled under a Done card while no window was
 * open, and a deleted card whose worktree the prune kept because it held work.
 * An answer that could not be had collects NOTHING — a stray costs disk, a
 * guess costs the user their agent's work.
 *
 * It still never acts on a recorded entry alone, mirroring
 * `stranded-child-reaper.service.ts`: each is CONFIRMED against git first, and
 * one that cannot be confirmed is left exactly where it is. The removal itself
 * is `settleWorktreeForTask`'s, so unsaved work is committed onto the task's
 * branch first and a worktree whose commit is refused stays. A path the
 * registry does not name is never touched.
 */
export async function reapFinishedWorktrees(
  oracles: FinishedOracles,
): Promise<{ removed: string[]; kept: string[] }> {
  const removed: string[] = [];
  const kept: string[] = [];
  const standing: WorktreeRecord[] = [];
  for (const record of readAllRows()) {
    if (!existsSync(record.path)) {
      // Gone from disk already — drop the row so it is not re-examined on
      // every pass. Nothing is deleted here.
      forget(record.path);
      removed.push(record.path);
      continue;
    }
    if (!isInsideWorktreesRoot(record.path)) {
      // Refused before `inspect`, which would otherwise run git inside it.
      forget(record.path);
      kept.push(record.path);
      continue;
    }
    standing.push(record);
  }
  if (standing.length === 0) {
    return { removed, kept };
  }
  const finished = new Map<OwnerKind, ReadonlySet<string>>();
  for (const [kind, ids] of Map.groupBy(
    standing.map(ownerOf),
    (owner) => owner.kind,
  )) {
    const over = await oracles[kind]?.(ids.map(({ id }) => id)).catch(
      () => null,
    );
    if (over !== undefined && over !== null) {
      finished.set(kind, over);
    }
  }
  for (const record of standing) {
    const { kind, id } = ownerOf(record);
    if (finished.get(kind)?.has(id) !== true) {
      kept.push(record.path);
      continue;
    }
    const state = await inspect(record);
    // Unconfirmable (no git, the project folder moved), or a path git no
    // longer calls a worktree of that repository — left exactly as they are,
    // row included, so a later pass that CAN confirm still gets its chance.
    if (state === null || !state.registered) {
      kept.push(record.path);
      continue;
    }
    const outcome = await SETTLE_FINISHED[kind](
      id,
      oracles[kind] ?? (async () => null),
    );
    (outcome.removed ? removed : kept).push(record.path);
  }
  return { removed, kept };
}

/**
 * Remove the worktree a task was given, if this app made one.
 *
 * Keyed by TASK rather than by path, because that is what a caller knows —
 * and looked up in the registry rather than computed, so a call can only ever
 * reach a path this app recorded creating.
 */
export async function pruneWorktreeForTask(taskId: string): Promise<boolean> {
  return inWorktreeTurn(taskWorktreePath(taskId), () =>
    pruneTaskRecord(taskId),
  );
}

async function pruneTaskRecord(taskId: string): Promise<boolean> {
  const record = readRegistry().find((row) => row.taskId === taskId);
  return record === undefined ? false : pruneRecord(record);
}

/**
 * {@link pruneWorktreeForTask} for a card that was deleted, once the daemon
 * says that no agent works in its worktree. A board that had not heard the
 * agent was back at work, or a card another agent deleted, asks for this under
 * a live agent; the worktree then stays until its work ends, and an answer
 * that could not be had keeps it too.
 */
export async function pruneDeletedCardWorktree(
  taskId: string,
  isFinished: (taskIds: string[]) => Promise<ReadonlySet<string> | null>,
): Promise<boolean> {
  return inWorktreeTurn(taskWorktreePath(taskId), async () => {
    const finished = await isFinished([taskId]).catch(() => null);
    return finished?.has(taskId) === true && (await pruneTaskRecord(taskId));
  });
}

/**
 * {@link pruneWorktreeForTask} for a scheduled fire's worktree: the
 * failed-start path, which refuses a dirty tree or one off its branch.
 */
export async function pruneFireWorktree(fireId: string): Promise<boolean> {
  return inWorktreeTurn(fireWorktreePath(fireId), async () => {
    const record = readFireRegistry().find((row) => row.fireId === fireId);
    return record === undefined ? false : pruneRecord(record);
  });
}

async function pruneRecord(record: WorktreeRecord): Promise<boolean> {
  // The ROW is refused here rather than at the delete, because everything
  // below RUNS GIT IN the path it names — and a directory this app does not
  // own is not one to run anything in, let alone remove.
  if (!isInsideWorktreesRoot(record.path)) {
    forget(record.path);
    return false;
  }
  // Keeps a worktree holding unsaved work: this is the FAILED-START and the
  // card-delete path, where nothing has said the work is finished and the only
  // copy of anything in there may be the agent's. `settleWorktreeForTask` is
  // the one that commits first and therefore may clear a dirty tree. A clean
  // tree off its task branch is kept too — see `readHeadState`.
  if (
    existsSync(record.path) &&
    ((await isDirty(record.path)) !== false ||
      (await readHeadState(record.path, record.branch)) !== 'task-branch')
  ) {
    return false;
  }
  return (await removeWorktree(record)) === null;
}

/**
 * The subject line of the commit that rescues an agent's unfinished work.
 *
 * CONVENTIONAL, because the repository is the USER's and a `commit-msg` hook
 * running commitlint is ordinary in the repositories this app is pointed at —
 * this one included. A message that cannot be committed is work that cannot be
 * rescued.
 */
function rescueCommitMessage(record: WorktreeRecord): string {
  return `chore(geniro): unfinished work from ${wordsOf(record).rescue} ${ownerOf(record).id}`;
}

/**
 * Commit whatever the agent left uncommitted, onto the branch it worked on.
 *
 * `git add -A` honours the repository's own `.gitignore`, so build output and
 * secrets the user already excludes stay excluded — what lands is the edits.
 *
 * The hooks are RUN rather than skipped. `--no-verify` is refused project-wide
 * and it would be the wrong trade here anyway: a repository whose hooks reject
 * an agent's half-finished tree is one where this returns false and the
 * worktree is KEPT, which is exactly the behaviour that existed before this
 * function and loses nothing. The same is true of a machine with no git
 * identity configured — one is never invented here, since a commit authored as
 * somebody the user did not choose is worse than a directory left on disk.
 */
async function commitUnfinishedWork(record: WorktreeRecord): Promise<boolean> {
  const apart =
    'owner' in record && record.owner === 'chat'
      ? (record.settingsFiles ?? [])
      : [];
  try {
    await git(record.path, ['add', '-A']);
    if (apart.length > 0) {
      await git(record.path, [...LITERAL, 'reset', '--quiet', '--', ...apart]);
    }
    const hasMore = await git(record.path, [
      'diff',
      '--cached',
      '--quiet',
    ]).then(
      () => false,
      () => true,
    );
    if (hasMore || apart.length === 0) {
      await git(record.path, ['commit', '-m', rescueCommitMessage(record)]);
    }
    if (apart.length > 0) {
      // Copies of the files on the user's own computer, which git may show by now.
      await git(record.path, [...LITERAL, 'clean', '-fxq', '--', ...apart]);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Collect the worktree of a card whose work is FINISHED, keeping what git can.
 *
 * Finished means the card is Done and no run is working in it — the daemon's
 * `isWorkFinished`, reached through the board's `work-finished` event and
 * through `reapFinishedWorktrees`. This used to run the moment a run SETTLED,
 * which was the wrong moment: a task's run is a chat the user continues after
 * review, and the CLI opens a turn of its own when a background command it
 * started reports back — so the directory went out from under a live
 * conversation (its next turn failed in 0ms, every message after it on `cwd
 * does not exist`), and took with it what no commit holds.
 *
 * The worktree is per task and the branch is per task, so an agent that
 * finished without committing has left the only copy of its work in a
 * directory nothing else collects — which is why `pruneWorktreeForTask`
 * refuses a dirty one, and why this commits before it removes. The branch is
 * never removed with the worktree, so once the work is on it every TRACKED
 * change can be got back. What `.gitignore` excludes cannot — an agent's
 * screenshots, its build output — and that is why the collection waits for
 * the user to call the card Done rather than for the agent to stop talking.
 *
 * A commit that could not be made is NOT a reason to remove anyway — the
 * worktree is kept and the caller is told which of the two happened.
 */
export async function settleWorktreeForTask(
  taskId: string,
): Promise<TaskWorktreeSettleResult> {
  return inWorktreeTurn(taskWorktreePath(taskId), () =>
    settleTaskRecord(taskId),
  );
}

async function settleTaskRecord(
  taskId: string,
): Promise<TaskWorktreeSettleResult> {
  const record = readRegistry().find((row) => row.taskId === taskId);
  if (record === undefined) {
    return NOTHING_SETTLED;
  }
  const outcome = await settleRecord(record);
  if (outcome.kept !== null && outcome.kept !== record.kept) {
    remember({ ...record, kept: outcome.kept });
  }
  return outcome;
}

/**
 * Why the copies of finished cards are still here, by card. Kept beside the
 * copy, since the attempt that found it may have run with no window open.
 */
export function readKeptReasons(): Record<string, string> {
  return Object.fromEntries(
    readRegistry().flatMap(({ taskId, kept }) =>
      typeof kept === 'string' ? [[taskId, kept]] : [],
    ),
  );
}

/**
 * {@link settleWorktreeForTask} for a scheduled fire's worktree: the same
 * commit-then-remove, the same keep rules, the branch left behind.
 */
export async function settleFireWorktree(
  fireId: string,
): Promise<TaskWorktreeSettleResult> {
  return inWorktreeTurn(fireWorktreePath(fireId), () =>
    settleFireRecord(fireId),
  );
}

async function settleFireRecord(
  fireId: string,
): Promise<TaskWorktreeSettleResult> {
  const record = readFireRegistry().find((row) => row.fireId === fireId);
  return record === undefined ? NOTHING_SETTLED : settleRecord(record);
}

const NOTHING_SETTLED: TaskWorktreeSettleResult = {
  removed: false,
  committed: false,
  kept: null,
};

function keptBecause(reason: string): TaskWorktreeSettleResult {
  return { ...NOTHING_SETTLED, kept: reason };
}

const HEAD_KEEPS: Record<Exclude<HeadState, 'task-branch'>, string> = {
  'in-progress': 'a merge or rebase is stopped half way in it',
  detached: 'its HEAD is not on a branch, so its commits could be lost',
  'other-branch': 'its agent moved it to another branch',
};
const UNREADABLE_WORKTREE = 'git could not say whether it holds unsaved work';
const HOLDS_REPOSITORY =
  'it holds another git repository, whose commits could be lost';
const COMMIT_REFUSED =
  'its unsaved changes could not be committed to its branch';
const CHANGED_MEANWHILE = 'its files changed while it was being put away';
const NOT_DELETED = 'its folder could not be deleted';

function gitRefusal(error: unknown): string {
  return `git refused: ${gitFailureLine(error, 'it did not say why')
    .replace(/^(fatal|error): /, '')
    .replace(/;$/, '')}`;
}

async function settleRecord(
  record: WorktreeRecord,
): Promise<TaskWorktreeSettleResult> {
  // Refused at the LOOKUP, before anything runs git in the path — the same
  // bound, and the same reason, as its sibling above.
  if (!isInsideWorktreesRoot(record.path)) {
    forget(record.path);
    return NOTHING_SETTLED;
  }
  if (!existsSync(record.path)) {
    await removeWorktree(record);
    return { removed: true, committed: false, kept: null };
  }
  const changed = changedSettings(record);
  if (changed.length > 0) {
    return keptBecause(changedSettingsWords(changed));
  }
  const dirty = await isDirty(record.path);
  if (dirty === null) {
    // Unconfirmable — git cannot say what is in there, so neither committing
    // nor removing is a thing to do on a guess.
    return keptBecause(
      (await holdsAnotherRepository(record.path)) === true
        ? HOLDS_REPOSITORY
        : UNREADABLE_WORKTREE,
    );
  }
  // Both halves below assume HEAD is the task's branch with nothing half-done:
  // the commit lands on whatever HEAD names, and the removal deletes whatever
  // HEAD alone holds. Anything else is KEPT, the direction the hook refusal
  // below already takes — see `readHeadState`.
  const head = await readHeadState(record.path, record.branch);
  if (head !== 'task-branch') {
    return keptBecause(head === null ? UNREADABLE_WORKTREE : HEAD_KEEPS[head]);
  }
  // The rescue commit would record a repository inside this one as a bare link,
  // and the removal would delete what the link points at.
  const nested = dirty && (await holdsAnotherRepository(record.path));
  if (nested !== false) {
    return keptBecause(
      nested === null ? UNREADABLE_WORKTREE : HOLDS_REPOSITORY,
    );
  }
  // A CLEAN tree needs no rescue commit: an empty one would put a commit on
  // every task branch saying nothing happened.
  const committed = dirty ? await commitUnfinishedWork(record) : false;
  if (dirty && !committed) {
    return keptBecause(COMMIT_REFUSED);
  }
  if (committed) {
    const now = await readHeadState(record.path, record.branch);
    if (now !== 'task-branch') {
      const why = now === null ? UNREADABLE_WORKTREE : HEAD_KEEPS[now];
      return { ...keptBecause(why), committed };
    }
  }
  const standing = await removeWorktree(record);
  return standing === null
    ? { removed: true, committed, kept: null }
    : { ...keptBecause(standing), committed };
}

/**
 * {@link settleWorktreeForTask}, once the daemon says, right before it, that
 * the card's work is finished. The `work-finished` event that asks for it can
 * be stale by the time it lands — an agent woken meanwhile works in this very
 * folder — and an answer that could not be had collects nothing.
 */
export async function settleFinishedWorktree(
  taskId: string,
  isFinished: FinishedOracle,
): Promise<TaskWorktreeSettleResult> {
  return onceFinished(taskWorktreePath(taskId), taskId, isFinished, () =>
    settleTaskRecord(taskId),
  );
}

/** {@link settleFinishedWorktree} for a scheduled fire. */
export async function settleFinishedFireWorktree(
  fireId: string,
  isFinished: FinishedOracle,
): Promise<TaskWorktreeSettleResult> {
  return onceFinished(fireWorktreePath(fireId), fireId, isFinished, () =>
    settleFireRecord(fireId),
  );
}

/** {@link settleFinishedWorktree} for a chat another Geniro started here. */
export async function settleFinishedChatWorktree(
  runId: string,
  isFinished: FinishedOracle,
): Promise<TaskWorktreeSettleResult> {
  return onceFinished(chatWorktreePath(runId), runId, isFinished, async () => {
    const record = chatRecordOf(runId);
    return record === undefined ? NOTHING_SETTLED : settleRecord(record);
  });
}

async function onceFinished(
  path: string,
  id: string,
  isFinished: FinishedOracle,
  settle: () => Promise<TaskWorktreeSettleResult>,
): Promise<TaskWorktreeSettleResult> {
  return inWorktreeTurn(path, async () => {
    const finished = await isFinished([id]).catch(() => null);
    return finished?.has(id) === true ? settle() : NOTHING_SETTLED;
  });
}

const SETTLE_FINISHED: Record<
  OwnerKind,
  (id: string, isFinished: FinishedOracle) => Promise<TaskWorktreeSettleResult>
> = {
  task: settleFinishedWorktree,
  'schedule-fire': settleFinishedFireWorktree,
  chat: settleFinishedChatWorktree,
};

/**
 * Remove one entry of the worktrees directory because the user pressed
 * Remove on it, named by its directory name.
 *
 * Wider than {@link reapFinishedWorktrees}, which runs unattended: a worktree
 * whose agent moved it to a branch of its own name is removed too, since its
 * commits are on that branch. What is never removed is work that would be lost
 * — unsaved changes (except on a finished card's own branch, which
 * {@link settleWorktreeForTask} commits first), a detached HEAD, an operation
 * stopped half way — or a worktree whose card is still open.
 *
 * A directory the registry does not name is removed only by git itself
 * (`worktree remove` without `--force`), after git lists it as a worktree of
 * its repository: the registry alone authorizes a recursive delete here.
 */
export async function removeWorktreeOnRequest(
  name: string,
  oracles: FinishedOracles,
): Promise<WorktreeRemoval> {
  const path = join(worktreesRoot(), name);
  return inWorktreeTurn(path, () => removeStandingWorktree(path, oracles));
}

async function removeStandingWorktree(
  path: string,
  oracles: FinishedOracles,
): Promise<WorktreeRemoval> {
  if (!isInsideWorktreesRoot(path) || !existsSync(path)) {
    return { removed: false, reason: 'it is no longer there' };
  }
  const record = readAllRows().find((row) => resolve(row.path) === path);
  if (record !== undefined) {
    const { kind, id } = ownerOf(record);
    const finished = await oracles[kind]?.([id]).catch(() => null);
    if (finished === undefined || finished === null) {
      return { removed: false, reason: wordsOf(record).unasked };
    }
    if (!finished.has(id)) {
      return { removed: false, reason: wordsOf(record).open };
    }
  }
  if (record !== undefined && !existsSync(record.folder)) {
    return {
      removed: false,
      reason:
        'its repository is not where it was (moved, deleted or on a disk that is not attached), so git cannot say what it holds',
    };
  }
  const folder = record?.folder ?? (await repositoryOf(path));
  if (folder === null) {
    return { removed: false, reason: 'git does not call it a worktree' };
  }
  const entries = await readWorktreeEntries(gitStdoutIn(folder));
  if (
    entries === null ||
    !entries.some((entry) => resolve(entry.path) === path)
  ) {
    return {
      removed: false,
      reason: 'git does not list it as a worktree of its repository',
    };
  }
  const head = await readHeadState(path, record?.branch ?? '');
  if (head === null || head === 'detached' || head === 'in-progress') {
    return {
      removed: false,
      reason: HEAD_KEEPS[head ?? 'detached'],
    };
  }
  if ((await holdsAnotherRepository(path)) === true) {
    return {
      removed: false,
      reason: `${HOLDS_REPOSITORY} — move it out or delete it first`,
    };
  }
  const changed = record === undefined ? [] : changedSettings(record);
  if (changed.length > 0) {
    return {
      removed: false,
      reason: `${changedSettingsWords(changed)} — move them out or delete them first`,
    };
  }
  const dirty = await isDirty(path);
  if (dirty === null) {
    return {
      removed: false,
      reason: UNREADABLE_WORKTREE,
    };
  }
  if (dirty) {
    if (record === undefined || head !== 'task-branch') {
      return {
        removed: false,
        reason: 'it holds unsaved changes — commit or discard them first',
      };
    }
    const outcome = await settleRecord(record);
    return outcome.removed
      ? { removed: true, reason: null }
      : {
          removed: false,
          reason: outcome.kept ?? COMMIT_REFUSED,
        };
  }
  if (record !== undefined) {
    const standing = await removeWorktree(record);
    return { removed: standing === null, reason: standing };
  }
  try {
    await git(folder, ['worktree', 'remove', '--', path]);
  } catch (error) {
    return {
      removed: false,
      reason: gitRefusal(error),
    };
  }
  return { removed: true, reason: null };
}

/** The repository a linked worktree belongs to, or null when git cannot say. */
async function repositoryOf(path: string): Promise<string | null> {
  const stdout = await gitStdoutIn(path)([
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
  ]);
  const common = stdout?.trim();
  if (!common) {
    return null;
  }
  return basename(common) === '.git' ? dirname(common) : common;
}
