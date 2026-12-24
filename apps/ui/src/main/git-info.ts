import { execFile } from 'node:child_process';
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
 * Every git call here is made under `git-safe-config.ts`'s config: the reads
 * a folder being OPENED triggers (`readGitInfo`, `readGitStamp`) under the
 * per-repository {@link readSafeConfig}, and the ACTIONS the user pressed for
 * (`switch`, `pull`, `stash`) under the plain {@link SAFE_CONFIG} — see
 * `readSafeConfig` for why the line falls there. The stash-tip reads touch refs
 * alone, so no filter can run in them and {@link READ_CONFIG} is enough.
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
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', [...config, ...args], {
      cwd,
      env: gitReadEnv(),
      timeout: GIT_TIMEOUT_MS,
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
  dir: string,
  self: string | null,
  config: readonly string[],
): Promise<{ held: BranchWorktree[]; main: string | null }> {
  const entries = await readWorktreeEntries((args) => git(dir, args, config));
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
 */
export async function readGitInfo(dir: string): Promise<GitInfo> {
  // Null is a config nobody could read, or a repository whose own filters
  // could not be neutralised — drawn as no repository at all, since every read
  // below would otherwise run them.
  const config = await readSafeConfig(dir, GIT_TIMEOUT_MS);
  if (config === null) {
    return NOT_A_REPO;
  }
  const inside = await git(dir, ['rev-parse', '--is-inside-work-tree'], config);
  if (inside !== 'true') {
    return NOT_A_REPO;
  }
  const [head, refs, status, root] = await Promise.all([
    git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'], config),
    git(
      dir,
      ['for-each-ref', '--format=%(refname:short)', 'refs/heads'],
      config,
    ),
    git(dir, ['status', '--porcelain', IGNORE_SUBMODULE_WORKTREES], config),
    // The worktree ROOT, not `dir`: a run's folder is routinely a subdirectory
    // of the checkout, and comparing that against the paths `worktree list`
    // prints would match none of them — leaving this folder's own branch listed
    // as held somewhere else, and unswitchable-to for good.
    git(dir, ['rev-parse', '--show-toplevel'], config),
  ]);
  const listed = await readWorktrees(dir, root, config);
  return {
    isRepo: true,
    branch: head === null || head === 'HEAD' ? null : head,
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
): Promise<BranchSwitchResult> {
  const info = await readGitInfo(dir);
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
      error: `${branch} is checked out in another worktree — this folder stays on ${info.branch ?? 'a detached HEAD'}`,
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
  try {
    // `switch`, never `checkout`: checkout resolves its argument as a branch OR
    // a pathspec, so in a repo holding a file named like the branch it would
    // RESTORE THAT FILE instead of switching — silently discarding edits. And
    // `git checkout -- <name>` is unambiguously the file form, not the branch
    // form. `switch` only ever means a branch. execFile takes an argv array, so
    // there is no shell to inject into either.
    await execFileAsync('git', [...SAFE_CONFIG, 'switch', branch], {
      cwd: dir,
      timeout: GIT_TIMEOUT_MS,
    });
  } catch (error) {
    return {
      ok: false,
      branch: info.branch,
      error: gitFailureLine(error, 'git switch failed'),
      dirty: false,
      worktree: null,
    };
  }
  return { ok: true, branch, error: null, dirty: false, worktree: null };
}

/**
 * The stash this makes, named so the user can find it if it has to be left
 * behind. `git stash pop` keeps the entry when applying it conflicts, which is
 * the one path where the message has to point somewhere.
 */
const PULL_STASH_MESSAGE = 'geniro: pull';

/** The stash {@link carryChangesToBranch} makes, named for the same reason. */
const CARRY_STASH_MESSAGE = 'geniro: bring changes along';

/**
 * Whether the current stash tip is the one THIS pull just pushed, not a
 * concurrent write from elsewhere.
 *
 * git prefixes every `--message` with `On <branch>: `, so the tip's subject
 * is never exactly {@link PULL_STASH_MESSAGE} — only ends with it.
 *
 * BOTH signals are required, and neither is sufficient alone. The subject alone
 * matches a LEFTOVER entry from an earlier run whose pop conflicted (the
 * documented `stashLeft` state) — and `git stash push` on a tree that is not
 * really dirty exits 0 having created nothing, which is reachable because
 * `readGitInfo` reports a FAILED `git status` as dirty. The ref alone matches a
 * concurrent `git stash` from the user's own terminal. Popping on either
 * mistake applies work this pull never moved.
 */
async function stashTipOid(dir: string): Promise<string | null> {
  return git(dir, ['rev-parse', '-q', '--verify', 'refs/stash'], READ_CONFIG);
}

async function stashTipSubject(dir: string): Promise<string | null> {
  return git(dir, ['log', '-1', '--format=%s', 'refs/stash'], READ_CONFIG);
}

/**
 * The ownership decision itself, separated from the three git reads that feed
 * it so both halves of the AND can be entered by a test — the reachable
 * mistakes need a `git status` failure to reproduce end to end, which a
 * real-repo spec cannot force.
 */
export function pullStashIsOurs(
  before: string | null,
  after: string | null,
  subject: string | null,
  message: string = PULL_STASH_MESSAGE,
): boolean {
  return (
    after !== null &&
    after !== before &&
    subject !== null &&
    subject.endsWith(message)
  );
}

/**
 * Move uncommitted work aside under `message`: `true` when an entry of ours
 * now needs popping back, `false` when there was nothing to move, or git's own
 * reason when the push failed — in which case nothing moved and the caller
 * must not go on to touch the tree.
 *
 * `--include-untracked`, because a new file the user has not added yet is work
 * in exactly the same sense as an edit to a tracked one, and a pull or switch
 * that writes a file into that path fails on it.
 */
async function stashWork(
  dir: string,
  dirty: boolean,
  message: string,
): Promise<boolean | string> {
  if (!dirty) {
    return false;
  }
  const before = await stashTipOid(dir);
  const push = await runGit(dir, [
    'stash',
    'push',
    '--include-untracked',
    '--message',
    message,
  ]);
  if (push !== true) {
    return push;
  }
  return pullStashIsOurs(
    before,
    await stashTipOid(dir),
    await stashTipSubject(dir),
    message,
  );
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
 * **The push runs on the pull's own budget, not the chip-read one**, and its
 * result is checked rather than discarded: a large tree's stash push can
 * outrun the chip-read timeout and be cut off mid-operation with the failure
 * invisible, after which a pull would run against a still-dirty tree with no
 * protection. A failed push aborts the pull rather than proceeding.
 *
 * Whether anything was stashed — and so needs popping back — is decided by the
 * new stash tip's own message AND its ref moving (see {@link pullStashIsOurs}),
 * not merely by the
 * stash ref having moved: the ref moving is also what a concurrent
 * `git stash` from somewhere else looks like, and popping that entry into the
 * tree is not this pull's business.
 */
export async function pullBranch(dir: string): Promise<BranchPullResult> {
  const info = await readGitInfo(dir);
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
  const stashed = await stashWork(dir, info.dirty, PULL_STASH_MESSAGE);
  if (typeof stashed === 'string') {
    // The tree is exactly as dirty as it was — nothing was moved aside, so
    // there is nothing to leave stashed, and a pull now would run against
    // uncommitted work with no protection.
    return { ok: false, branch, error: stashed, stashLeft: null };
  }
  const pull = await runGit(dir, ['pull', '--ff-only']);
  const restore = stashed ? await runGit(dir, ['stash', 'pop']) : null;
  const stashLeft = restore !== null && restore !== true ? 'stash@{0}' : null;
  if (pull !== true) {
    return {
      ok: false,
      branch,
      error: pull,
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
  const info = await readGitInfo(dir);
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
      error: `${branch} is checked out in another worktree — this folder stays on ${info.branch ?? 'a detached HEAD'}`,
      stashLeft: null,
    };
  }
  const stashed = await stashWork(dir, info.dirty, CARRY_STASH_MESSAGE);
  if (typeof stashed === 'string') {
    return { ok: false, branch: info.branch, error: stashed, stashLeft: null };
  }
  const moved = await runGit(dir, ['switch', branch]);
  const restore = stashed ? await runGit(dir, ['stash', 'pop']) : null;
  const stashLeft = restore !== null && restore !== true ? 'stash@{0}' : null;
  if (moved !== true) {
    return { ok: false, branch: info.branch, error: moved, stashLeft };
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
  return { ok: true, branch, error: null, stashLeft: null };
}

/**
 * Run one git command for its OUTCOME: `true`, or the line of git's stderr
 * that says why it failed ({@link gitFailureLine}).
 *
 * Separate from {@link git}, which answers with stdout and swallows the reason
 * — right for reading state, useless for an action whose whole value on failure
 * is git's explanation of what it refused and why.
 */
async function runGit(dir: string, args: string[]): Promise<true | string> {
  try {
    await execFileAsync('git', [...SAFE_CONFIG, ...args], {
      cwd: dir,
      timeout: GIT_PULL_TIMEOUT_MS,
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
