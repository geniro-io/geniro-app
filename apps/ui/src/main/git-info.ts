import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

import type {
  BranchCarryResult,
  BranchPullResult,
  BranchSwitchResult,
  BranchWorktree,
  GitHead,
  GitInfo,
  GitStamp,
} from '../shared/contracts';
import {
  ACCOUNT_UNKNOWN,
  ACCOUNT_UNKNOWN_REASON,
  folderAccount,
  withAccount,
} from './code-account-env';
import { gitFailureLine } from './git-failure';
import {
  gitReadEnv,
  IGNORE_SUBMODULE_WORKTREES,
  READ_CONFIG,
  readSafeConfig,
  SAFE_CONFIG,
} from './git-safe-config';
import { readWorktreeEntries } from './worktree-list';

const execFileAsync = promisify(execFile);

/** No git call may hang the composer's chip render. */
const GIT_TIMEOUT_MS = 5000;

/**
 * A pull talks to a remote, so it gets its own budget: five seconds is a
 * generous limit on reading a local ref and a mean one on a fetch over a slow
 * link, and a pull cut off mid-transfer for want of a few seconds is a failure
 * the user reads as a bug.
 */
const GIT_PULL_TIMEOUT_MS = 60_000;

/**
 * A command that rewrites the working tree runs the repository's own filters
 * and hooks (Git LFS, an install after a checkout). Cut off halfway it leaves
 * files of two branches in the user's folder, so it gets minutes.
 */
const GIT_TREE_TIMEOUT_MS = 5 * 60_000;

/**
 * Every git call here is made under `git-safe-config.ts`'s config: the reads
 * a folder being OPENED triggers (`readGitInfo`, `readGitStamp`) under the
 * per-repository {@link readSafeConfig}, and the ACTIONS the user pressed for
 * (`switch`, `pull`, `stash`) under the plain {@link SAFE_CONFIG} — see
 * `readSafeConfig` for why the line falls there. The stash and upstream reads touch refs
 * and config alone, so no filter can run in them and {@link READ_CONFIG} is enough.
 */
const NOT_A_REPO: GitInfo = {
  isRepo: false,
  branch: null,
  branches: [],
  dirty: false,
  worktrees: [],
  worktreeOf: null,
};

/**
 * Run one git command in `cwd`. Never throws: a missing binary, a non-repo
 * directory and a failed subcommand are all "no answer" to a caller that only
 * wants to decide whether to show a chip.
 */
async function git(
  cwd: string,
  args: string[],
  config: readonly string[],
  // A repo with thousands of branches must not blow up the IPC payload.
  maxBuffer: number = 1024 * 1024,
  timeout: number = GIT_TIMEOUT_MS,
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', [...config, ...args], {
      cwd,
      env: gitReadEnv(),
      timeout,
      maxBuffer,
    });
    return stdout.trim();
  } catch {
    return null;
  }
}

/**
 * Which branches OTHER worktrees of this repo hold, and where — plus the MAIN
 * checkout, which git always lists first.
 *
 * The porcelain form is parsed rather than the human one for the reason every
 * other git read here gives: `--porcelain` is a documented, locale-independent
 * format, while the plain listing pads columns and abbreviates. The read is
 * `readWorktreeEntries`, shared with the changes reader.
 *
 * `self` — this folder's own worktree root — is dropped: the branch it holds is
 * the one already checked out here, and calling that "held elsewhere" would put
 * the current branch behind a refusal.
 */
async function readWorktrees(
  read: (args: string[]) => Promise<string | null>,
  self: string | null,
): Promise<{ held: BranchWorktree[]; main: string | null }> {
  const entries = await readWorktreeEntries(read);
  if (entries === null) {
    return { held: [], main: null };
  }
  const held: BranchWorktree[] = [];
  for (const { path, branch } of entries) {
    if (path !== self && branch?.startsWith('refs/heads/')) {
      held.push({ branch: branch.slice('refs/heads/'.length), path });
    }
  }
  return { held, main: entries[0]?.path ?? null };
}

/**
 * Describe the git state of a folder for the composer's branch chip.
 *
 * A detached HEAD reports `branch: null` — there is no branch to name, and
 * claiming one ("HEAD") would put a bogus entry in the picker.
 *
 * An action passes a longer `timeout` than the chip: a status cut off for time
 * reads as uncommitted work, and would refuse the switch over a clean folder.
 */
export async function readGitInfo(
  dir: string,
  timeout: number = GIT_TIMEOUT_MS,
): Promise<GitInfo> {
  // Null is a config nobody could read, or a repository whose own filters
  // could not be neutralised — drawn as no repository at all, since every read
  // below would otherwise run them.
  const config = await readSafeConfig(dir, timeout);
  if (config === null) {
    return NOT_A_REPO;
  }
  const read = (args: string[]): Promise<string | null> =>
    git(dir, args, config, undefined, timeout);
  const inside = await read(['rev-parse', '--is-inside-work-tree']);
  if (inside !== 'true') {
    return NOT_A_REPO;
  }
  const [head, refs, status, root] = await Promise.all([
    read(['rev-parse', '--symbolic-full-name', 'HEAD']),
    read(['for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads']),
    read(['status', '--porcelain', IGNORE_SUBMODULE_WORKTREES]),
    // The worktree ROOT, not `dir`: a run's folder is routinely a subdirectory
    // of the checkout, and comparing that against the paths `worktree list`
    // prints would match none of them — leaving this folder's own branch listed
    // as held somewhere else, and unswitchable-to for good.
    read(['rev-parse', '--show-toplevel']),
  ]);
  const listed = await readWorktrees(read, root);
  return {
    isRepo: true,
    branch: head?.startsWith('refs/heads/')
      ? head.slice('refs/heads/'.length)
      : null,
    branches: refs === null || refs === '' ? [] : refs.split('\n'),
    // `null` = the status call itself failed; treating that as clean would let
    // a checkout run without the guard ever having looked.
    dirty: status === null || status !== '',
    worktrees: listed.held,
    // Compared against the ROOT for the reason `readWorktrees` is handed it: a
    // run's folder is routinely a subdirectory, and the listing prints roots.
    // The main checkout is nobody's worktree, so it names nothing.
    worktreeOf:
      listed.main !== null && root !== null && listed.main !== root
        ? listed.main
        : null,
  };
}

/**
 * Switch `dir` to `branch`, but never over uncommitted work.
 *
 * The dirty check is re-run here rather than trusted from the renderer's last
 * {@link readGitInfo}: that snapshot can be seconds old, and the whole point of
 * the guard is that the tree may have changed since the chip was drawn.
 */
export async function switchBranch(
  dir: string,
  branch: string,
  timeout: number = GIT_TREE_TIMEOUT_MS,
): Promise<BranchSwitchResult> {
  const info = await readGitInfo(dir, GIT_TREE_TIMEOUT_MS);
  if (!info.isRepo) {
    return {
      ok: false,
      branch: null,
      error: 'Not a git repository',
      dirty: false,
      worktree: null,
    };
  }
  if (info.branch === branch) {
    return { ok: true, branch, error: null, dirty: false, worktree: null };
  }
  // BEFORE the dirty guard, because it outranks it: git will not check a branch
  // out into two worktrees however clean the tree is, so committing or pulling
  // changes nothing here — and offering Pull, which the dirty refusal does,
  // would be a control that has no way to help.
  //
  // Decided from the worktree LISTING rather than from git's `fatal: '<branch>'
  // is already used by worktree at …`, which is prose: it is translated under a
  // non-English locale, and matching it is how a refusal silently degrades into
  // "git switch failed" on someone else's machine.
  const held = info.worktrees.find((entry) => entry.branch === branch);
  if (held) {
    return {
      ok: false,
      branch: info.branch,
      error: `${branch} is checked out in another copy of this repository — this folder stays on ${info.branch ?? 'a detached HEAD'}`,
      dirty: false,
      worktree: held.path,
    };
  }
  if (info.dirty) {
    return {
      ok: false,
      branch: info.branch,
      // No longer an instruction ("commit or stash them first"): the app can
      // now do the useful half itself, so the sentence states the situation and
      // the button beside it offers the way out.
      error: 'Uncommitted changes in this folder — the branch stays put',
      dirty: true,
      worktree: null,
    };
  }
  const { moved, error } = await moveToBranch(
    dir,
    branch,
    info.branch,
    timeout,
  );
  return {
    ok: moved,
    branch: moved ? branch : info.branch,
    error,
    dirty: false,
    worktree: null,
  };
}

/**
 * `git switch` over a clean tree, told by where the folder ENDED UP rather
 * than by git's exit code: a post-checkout hook that fails or outlasts the
 * budget leaves the folder on the new branch, while a checkout cut off midway
 * leaves it on the old one with files of the new.
 */
async function moveToBranch(
  dir: string,
  branch: string,
  from: string | null,
  timeout: number,
): Promise<{ moved: boolean; error: string | null }> {
  try {
    // `switch`, never `checkout`: checkout resolves its argument as a branch OR
    // a pathspec, so in a repo holding a file named like the branch it would
    // RESTORE THAT FILE instead of switching — silently discarding edits. And
    // `git checkout -- <name>` is unambiguously the file form, not the branch
    // form. `switch` only ever means a branch. execFile takes an argv array, so
    // there is no shell to inject into either.
    await execFileAsync('git', [...SAFE_CONFIG, 'switch', branch], {
      cwd: dir,
      timeout,
      maxBuffer: 32 * 1024 * 1024,
    });
    return { moved: true, error: null };
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error as Error & { killed?: boolean }).killed === true;
    const now = await readGitInfo(dir, GIT_TREE_TIMEOUT_MS);
    if (now.branch === branch) {
      return {
        moved: true,
        error: `Switched to ${branch}, but this repository's post-checkout hook ${timedOut ? 'did not finish in time' : 'failed'}`,
      };
    }
    if (timedOut) {
      return {
        moved: false,
        error: `Switching to ${branch} took too long and was stopped — this folder is still on ${from ?? 'a detached HEAD'}${now.dirty ? `, with some files of ${branch} left in it` : ''}`,
      };
    }
    return { moved: false, error: gitFailureLine(error, 'git switch failed') };
  }
}

/**
 * The stash a pull makes, named so the user can find it if it has to be left
 * behind: a restore that conflicts keeps the entry.
 */
const PULL_STASH_MESSAGE = 'geniro: pull';

/** The stash {@link carryChangesToBranch} makes, named for the same reason. */
const CARRY_STASH_MESSAGE = 'geniro: bring changes along';

/**
 * The repository's stash, newest first, so an entry's place is its
 * `stash@{n}`. The list belongs to every worktree of the repository: another
 * agent's `git stash` moves the places at any moment, and only the commit id
 * names one entry for good. Null when git could not say.
 */
async function readStash(
  dir: string,
): Promise<{ oid: string; subject: string }[] | null> {
  const list = await git(
    dir,
    ['stash', 'list', '--format=%H %s'],
    READ_CONFIG,
    undefined,
    GIT_PULL_TIMEOUT_MS,
  );
  if (list === null) {
    return null;
  }
  return list === ''
    ? []
    : list.split('\n').map((line) => {
        const at = line.indexOf(' ');
        return { oid: line.slice(0, at), subject: line.slice(at + 1) };
      });
}

async function stashPlace(dir: string, oid: string): Promise<string | null> {
  const at = (await readStash(dir))?.findIndex((entry) => entry.oid === oid);
  return at === undefined || at === -1 ? null : `stash@{${at}}`;
}

/**
 * Move uncommitted work aside under `message`: the entry's commit id when it
 * now needs putting back, null when there was nothing to move, or a refusal —
 * after which the caller must not go on to touch the tree.
 *
 * The message carries an id of its own, so the entry found under it is this
 * push's and never one another worktree pushed meanwhile, nor a leftover of an
 * earlier run: `git stash push` on a tree that is not really dirty exits 0
 * having created nothing.
 *
 * `--include-untracked`, because a new file the user has not added yet is work
 * in exactly the same sense as an edit to a tracked one, and a pull or switch
 * that writes a file into that path fails on it.
 */
async function stashWork(
  dir: string,
  dirty: boolean,
  message: string,
): Promise<{ oid: string | null } | { refused: string }> {
  if (!dirty) {
    return { oid: null };
  }
  const named = `${message} ${randomUUID().slice(0, 8)}`;
  const push = await runGit(dir, [
    'stash',
    'push',
    '--include-untracked',
    '--message',
    named,
  ]);
  if (push !== true) {
    return { refused: push };
  }
  const entries = await readStash(dir);
  if (entries === null) {
    return {
      refused: `Your changes were stashed as “${named}”, but git could not list the stash to put them back`,
    };
  }
  return {
    oid: entries.find((entry) => entry.subject.endsWith(named))?.oid ?? null,
  };
}

/**
 * Put the work {@link stashWork} moved aside back into the tree, what was staged
 * staged again: null once it is there, or where the entry is still kept when it
 * would not apply. Where the index alone will not go back git refuses before it
 * touches a file, and the work then returns unstaged.
 */
async function restoreWork(
  dir: string,
  oid: string | null,
): Promise<string | null> {
  if (oid === null) {
    return null;
  }
  if (
    (await runGit(dir, ['stash', 'apply', '--index', oid])) !== true &&
    (await runGit(dir, ['stash', 'apply', oid])) !== true
  ) {
    return (await stashPlace(dir, oid)) ?? oid;
  }
  await dropStash(dir, oid);
  return null;
}

/**
 * Drop one entry by its commit id. git drops by place only, and a push from
 * another worktree between the read and the drop moves the places, so an entry
 * dropped by mistake is stored back; ours then stays as a spare copy.
 */
async function dropStash(dir: string, oid: string): Promise<void> {
  const place = await stashPlace(dir, oid);
  if (place === null) {
    return;
  }
  const said = await git(dir, ['stash', 'drop', place], SAFE_CONFIG);
  const dropped = /\(([0-9a-f]{40,64})\)/.exec(said ?? '')?.[1];
  if (dropped === undefined || dropped === oid) {
    return;
  }
  const subject = await git(
    dir,
    ['log', '-1', '--format=%s', dropped],
    READ_CONFIG,
  );
  await runGit(dir, ['stash', 'store', '--message', subject ?? 'WIP', dropped]);
}

/**
 * Bring the folder's branch up to date WITHOUT losing uncommitted work:
 * stash → `git pull --ff-only` → put the stash back.
 *
 * **`--ff-only`, deliberately.** A fast-forward is the only pull that cannot
 * leave a repository in a state the user then has to resolve — no merge commit
 * they did not ask for, no half-finished rebase, no conflict in a tree they were
 * not looking at. A diverged branch is refused with git's own sentence, which is
 * the honest answer: what to do about a divergence is not a decision a button in
 * a chat composer gets to take.
 *
 * **The stash is put back on EVERY path, including a failed pull.** Hiding the
 * user's work and then failing before restoring it is the one outcome this must
 * never produce — it looks exactly like the edits were destroyed. When the pop
 * itself conflicts git keeps the entry, and {@link BranchPullResult.stashLeft}
 * says where it is rather than leaving the user to guess.
 *
 * **The push's result is checked rather than discarded**: a pull after a push
 * that failed would run against a still-dirty tree with no protection.
 */
export async function pullBranch(dir: string): Promise<BranchPullResult> {
  const info = await readGitInfo(dir, GIT_TREE_TIMEOUT_MS);
  if (!info.isRepo) {
    return {
      ok: false,
      branch: null,
      error: 'Not a git repository',
      stashLeft: null,
    };
  }
  if (info.branch === null) {
    // A detached HEAD has no upstream to pull from, and `git pull` there would
    // be a question about which ref — one this has no business guessing at.
    return {
      ok: false,
      branch: null,
      error: 'Detached HEAD — check out a branch first',
      stashLeft: null,
    };
  }
  const branch = info.branch;
  const upstream = await git(
    dir,
    ['config', '--get', `branch.${branch}.merge`],
    READ_CONFIG,
  );
  if (upstream === null) {
    return {
      ok: false,
      branch,
      error: `${branch} has no remote branch to pull from`,
      stashLeft: null,
    };
  }
  const account = await folderAccount(dir);
  if (account === ACCOUNT_UNKNOWN) {
    return {
      ok: false,
      branch,
      error: ACCOUNT_UNKNOWN_REASON,
      stashLeft: null,
    };
  }
  const stashed = await stashWork(dir, info.dirty, PULL_STASH_MESSAGE);
  if ('refused' in stashed) {
    return { ok: false, branch, error: stashed.refused, stashLeft: null };
  }
  const pull = await runGit(
    dir,
    ['pull', '--ff-only'],
    GIT_PULL_TIMEOUT_MS,
    withAccount(process.env, account.env),
  );
  const stashLeft = await restoreWork(dir, stashed.oid);
  if (pull !== true) {
    return {
      ok: false,
      branch,
      error: withStashLeft(pull, stashLeft),
      stashLeft,
    };
  }
  if (stashLeft !== null) {
    return {
      ok: false,
      branch,
      // The pull SUCCEEDED and the restore did not, which is a different thing
      // to report: the branch moved, the work is safe, and it is sitting in a
      // stash the user has to apply by hand.
      error: `Pulled, but your changes could not be restored — they are kept in ${stashLeft}`,
      stashLeft,
    };
  }
  return { ok: true, branch, error: null, stashLeft: null };
}

/**
 * Switch `dir` to `branch` and take the uncommitted work along: stash →
 * `git switch` → put the stash back on the new branch.
 *
 * The way out of {@link switchBranch}'s dirty refusal that actually reaches the
 * branch the user picked. A pull cannot be that way out — it puts the work back
 * on the SAME branch, so the tree is exactly as dirty afterwards and the guard
 * refuses the switch again.
 *
 * The same promises as {@link pullBranch}: a failed stash push touches nothing,
 * a failed switch puts the work back where it was, and a restore that
 * conflicts leaves the entry and says where ({@link BranchCarryResult.stashLeft}).
 * A branch another worktree holds is refused before anything moves, for the
 * reason `switchBranch` gives.
 */
export async function carryChangesToBranch(
  dir: string,
  branch: string,
): Promise<BranchCarryResult> {
  const info = await readGitInfo(dir, GIT_TREE_TIMEOUT_MS);
  if (!info.isRepo) {
    return {
      ok: false,
      branch: null,
      error: 'Not a git repository',
      stashLeft: null,
    };
  }
  if (info.branch === branch) {
    return { ok: true, branch, error: null, stashLeft: null };
  }
  if (info.worktrees.some((entry) => entry.branch === branch)) {
    return {
      ok: false,
      branch: info.branch,
      error: `${branch} is checked out in another copy of this repository — this folder stays on ${info.branch ?? 'a detached HEAD'}`,
      stashLeft: null,
    };
  }
  const stashed = await stashWork(dir, info.dirty, CARRY_STASH_MESSAGE);
  if ('refused' in stashed) {
    return {
      ok: false,
      branch: info.branch,
      error: stashed.refused,
      stashLeft: null,
    };
  }
  const { moved, error } = await moveToBranch(
    dir,
    branch,
    info.branch,
    GIT_TREE_TIMEOUT_MS,
  );
  const stashLeft = await restoreWork(dir, stashed.oid);
  if (!moved) {
    return {
      ok: false,
      branch: info.branch,
      error: withStashLeft(error ?? 'git switch failed', stashLeft),
      stashLeft,
    };
  }
  if (stashLeft !== null) {
    return {
      ok: false,
      branch,
      // The switch SUCCEEDED and the restore did not: the branch moved, the
      // work is safe, and it is sitting in a stash the user applies by hand.
      error: `Switched to ${branch}, but your changes could not be restored — they are kept in ${stashLeft}`,
      stashLeft,
    };
  }
  return { ok: true, branch, error, stashLeft: null };
}

/** A failure, with where the user's work is when it could not be put back. */
function withStashLeft(error: string, stashLeft: string | null): string {
  return stashLeft === null
    ? error
    : `${error} — your changes are kept in ${stashLeft}`;
}

/**
 * Run one git command for its OUTCOME: `true`, or the line of git's stderr
 * that says why it failed ({@link gitFailureLine}).
 *
 * Separate from {@link git}, which answers with stdout and swallows the reason
 * — right for reading state, useless for an action whose whole value on failure
 * is git's explanation of what it refused and why.
 */
async function runGit(
  dir: string,
  args: string[],
  timeout: number = GIT_TREE_TIMEOUT_MS,
  env: NodeJS.ProcessEnv = process.env,
): Promise<true | string> {
  try {
    await execFileAsync('git', [...SAFE_CONFIG, ...args], {
      cwd: dir,
      timeout,
      env,
    });
    return true;
  } catch (error) {
    return gitFailureLine(error, `git ${args[0]} failed`);
  }
}

/** A commit id as `rev-parse` prints one — never abbreviated. */
const FULL_SHA = /^[0-9a-f]{40}$/;

/**
 * Where a folder stands RIGHT NOW — the commit it has checked out and whether
 * it already carries uncommitted work. Stamped onto a chat when it is created,
 * so the diff view has a fixed point to measure against.
 *
 * Its own read rather than a field on {@link GitInfo}: that type is rendered by the composer's chip on every folder change, and widening
 * it would put a sha through five files and two `NOT_A_REPO` literals for a
 * reading one caller takes once per chat. Two subprocesses against that
 * function's five, for the same reason.
 *
 * A non-repository, a checkout with no commits and a missing `git` all answer
 * `{sha: null, dirty: null}` — {@link git} never throws, and both reads fail on
 * each of them.
 */
export async function readGitStamp(dir: string): Promise<GitStamp> {
  const config = await readSafeConfig(dir, GIT_TIMEOUT_MS);
  if (config === null) {
    return { sha: null, dirty: null };
  }
  const [head, status] = await Promise.all([
    git(dir, ['rev-parse', 'HEAD'], config),
    git(dir, ['status', '--porcelain', IGNORE_SUBMODULE_WORKTREES], config),
  ]);
  return {
    // Checked here as well as at the daemon's edge, and this is the side that
    // decides what a bad reading COSTS: the stamp rides chat creation, whose
    // schema refuses anything but a commit id, so a surprising line from git
    // filtered out here loses the stamp where passing it on would fail the
    // whole chat.
    sha: head !== null && FULL_SHA.test(head) ? head : null,
    // `null` = the status call itself failed, and here that means UNMEASURED
    // rather than dirty — the opposite of {@link readGitInfo}, deliberately.
    // That one gates a checkout switch, where an unknown answer must fail
    // closed; this one is a record, and recording `false` would assert a clean
    // tree nobody looked at.
    dirty: status === null ? null : status !== '',
  };
}

/**
 * How many files of the checkout `dir` is in hold uncommitted changes, every
 * untracked file counted, whatever `status.showUntrackedFiles` says. Null when
 * git could not say, in no repository included.
 */
export async function countChangedFiles(dir: string): Promise<number | null> {
  const config = await readSafeConfig(dir, GIT_TIMEOUT_MS);
  if (config === null) {
    return null;
  }
  const status = await git(
    dir,
    [
      'status',
      '--porcelain',
      '--untracked-files=all',
      IGNORE_SUBMODULE_WORKTREES,
    ],
    config,
    32 * 1024 * 1024,
  );
  return status === null ? null : status === '' ? 0 : status.split('\n').length;
}

/**
 * The repository a folder belongs to and the branch it has checked out — what a folder's line
 * totals are keyed by. The ROOT rather than the folder, because the totals are measured over
 * the whole repository: a thread in `apps/ui` and one at the root of the same checkout measure
 * the same changes, and must be one series.
 *
 * Its own read rather than {@link readGitStamp}, which also runs `git status` over the whole
 * tree — a cost the line measurement pays after every turn and has no use for. ONE process,
 * and under {@link READ_CONFIG} alone: `rev-parse` reads no index and runs no filter, so the
 * repository's drivers need no neutralising pass first.
 *
 * Null for a folder that is not a repository or whose repository has no commit yet, since
 * there is nothing to measure against.
 */
export async function readGitHead(dir: string): Promise<GitHead | null> {
  // Three lines: the top level, HEAD's commit, and the branch — `HEAD` itself when detached.
  // A repository with no commit fails outright, which is the null it should be.
  const out = await git(
    dir,
    ['rev-parse', '--show-toplevel', 'HEAD', '--abbrev-ref', 'HEAD'],
    READ_CONFIG,
  );
  // Read from the END: the top level is printed unquoted, so a path holding a newline is
  // several lines, while the commit and the branch are one line each.
  const lines = out?.split('\n') ?? [];
  const branch = lines.at(-1);
  const head = lines.at(-2);
  const root = lines.slice(0, -2).join('\n');
  if (!root || head === undefined || !FULL_SHA.test(head)) {
    return null;
  }
  return { root, branch: branch && branch !== 'HEAD' ? branch : null };
}
