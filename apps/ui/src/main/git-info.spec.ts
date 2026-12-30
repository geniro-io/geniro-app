import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  carryChangesToBranch,
  countChangedFiles,
  pullBranch,
  readGitHead,
  readGitInfo,
  readGitStamp,
  switchBranch,
} from './git-info';

vi.mock('./code-account-env', async (importOriginal) =>
  (await import('./__tests__/fake-code-accounts')).fakeCodeAccounts(
    importOriginal,
  ),
);

/**
 * Driven against REAL repositories, not a mocked `execFile`. The behaviour
 * under test is git's own — which argument forms resolve a branch, when a
 * checkout is refused — and a mock would only replay this file's assumptions
 * about it. That is exactly how `git checkout -- <name>` looked correct while
 * meaning "restore this path".
 */

/**
 * A budget sized for what these tests actually do, replacing vitest's 5s
 * default — which is a default, not a decision anyone made about this file.
 *
 * Every case here spawns EIGHT git subprocesses against a real temp repo
 * (`init`, two `config`s, `add`, `commit`, then `readGitInfo`'s own reads),
 * all of it real process + filesystem work. Fast on an idle machine, and on a
 * shared CI runner executing 88 spec files in parallel it crossed 5s and
 * failed on wall-clock alone — never on an assertion.
 *
 * This is not a retry around nondeterminism: the outcome is deterministic and
 * the assertions are untouched. Mocking `execFile` to make it fast is the
 * change that WOULD weaken it, for the reason the block above gives.
 */
vi.setConfig({ testTimeout: 30_000 });

let dir = '';
/** Extra checkouts a case added with `git worktree add`, removed with `dir`. */
let worktrees: string[] = [];

const run = (args: string[], cwd = dir): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

/**
 * Like {@link run}, but for a git command that is EXPECTED to exit non-zero —
 * a conflicted `merge` exits 1 by design, and only the resulting repo state
 * matters to the tests that use this.
 */
const runIgnoringFailure = (args: string[], cwd = dir): void => {
  try {
    execFileSync('git', args, { cwd, encoding: 'utf8' });
  } catch {
    // Intentional: the caller wants the state a failing command leaves behind.
  }
};

/** A repo on `main` with one commit. */
function initRepo(): void {
  run(['init', '-b', 'main', '-q', dir], tmpdir());
  run(['config', 'user.email', 'test@example.com']);
  run(['config', 'user.name', 'Test']);
  writeFileSync(join(dir, 'README.md'), 'hello\n');
  run(['add', '.']);
  run(['commit', '-q', '-m', 'init']);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'geniro-git-'));
  worktrees = [];
});

afterEach(() => {
  for (const worktree of worktrees) {
    rmSync(worktree, { recursive: true, force: true });
  }
  rmSync(dir, { recursive: true, force: true });
});

describe('readGitInfo', () => {
  it('reports a plain folder as not a repo', async () => {
    expect(await readGitInfo(dir)).toEqual({
      isRepo: false,
      branch: null,
      branches: [],
      dirty: false,
      worktrees: [],
      worktreeOf: null,
    });
  });

  it('names, switches to and pulls a branch that shares its name with a tag', async () => {
    initRepo();
    run(['branch', 'release']);
    run(['tag', 'release']);

    expect((await readGitInfo(dir)).branches).toEqual(['main', 'release']);
    expect(await switchBranch(dir, 'release')).toEqual({
      ok: true,
      branch: 'release',
      error: null,
      dirty: false,
      worktree: null,
    });
    expect((await readGitInfo(dir)).branch).toBe('release');
    expect((await pullBranch(dir)).error).toBe(
      'release has no remote branch to pull from',
    );
  });

  it('names no branch on a detached HEAD', async () => {
    initRepo();
    run(['checkout', '-q', '--detach']);

    expect((await readGitInfo(dir)).branch).toBeNull();
  });

  it('reports the current branch, every local branch, and a clean tree', async () => {
    initRepo();
    run(['branch', 'feat/chips']);

    expect(await readGitInfo(dir)).toEqual({
      isRepo: true,
      branch: 'main',
      branches: ['feat/chips', 'main'],
      dirty: false,
      worktrees: [],
      worktreeOf: null,
    });
  });

  it('reports an uncommitted change as dirty', async () => {
    initRepo();
    writeFileSync(join(dir, 'README.md'), 'edited\n');

    expect((await readGitInfo(dir)).dirty).toBe(true);
  });

  it('reports an untracked file as dirty', async () => {
    // An untracked file is lost by a checkout that would overwrite it, so the
    // guard has to treat it as work in progress just like a modification.
    initRepo();
    writeFileSync(join(dir, 'scratch.txt'), 'notes\n');

    expect((await readGitInfo(dir)).dirty).toBe(true);
  });

  it('names no branch on a detached HEAD', async () => {
    initRepo();
    run(['checkout', '-q', '--detach']);

    const info = await readGitInfo(dir);
    expect(info.isRepo).toBe(true);
    expect(info.branch).toBeNull();
  });

  it('names the branches other worktrees hold, and where they are', async () => {
    initRepo();
    const other = join(dir, '..', `${basename(dir)}-wt`);
    run(['worktree', 'add', '-q', '-b', 'feat/elsewhere', other]);
    worktrees.push(other);

    const info = await readGitInfo(dir);

    // Still a branch of this repo — it is listed, and it is one the user can
    // work on. What the extra field says is WHERE.
    expect(info.branches).toContain('feat/elsewhere');
    expect(info.worktrees).toEqual([
      { branch: 'feat/elsewhere', path: realpathSync(other) },
    ]);
  });

  it('does NOT report this folder’s own branch as held elsewhere', async () => {
    // The listing includes the current worktree, so without the self-filter the
    // branch already checked out here would read as unreachable — and the chip
    // would refuse to switch back to it.
    initRepo();
    const other = join(dir, '..', `${basename(dir)}-wt`);
    run(['worktree', 'add', '-q', '-b', 'feat/elsewhere', other]);
    worktrees.push(other);

    expect((await readGitInfo(dir)).worktrees).not.toContainEqual(
      expect.objectContaining({ branch: 'main' }),
    );
  });

  it('reports the worktrees from a SUBDIRECTORY of the checkout too', async () => {
    // A run's folder is routinely a subdirectory. `worktree list` prints
    // checkout ROOTS, so a self-filter comparing against the folder itself
    // would match nothing here and file this checkout's own branch as held
    // somewhere else.
    initRepo();
    const other = join(dir, '..', `${basename(dir)}-wt`);
    run(['worktree', 'add', '-q', '-b', 'feat/elsewhere', other]);
    worktrees.push(other);
    mkdirSync(join(dir, 'apps', 'ui'), { recursive: true });

    const info = await readGitInfo(join(dir, 'apps', 'ui'));

    expect(info.worktrees).toEqual([
      { branch: 'feat/elsewhere', path: realpathSync(other) },
    ]);
  });

  it('names the checkout a LINKED worktree was cut from, and nothing for the checkout itself', async () => {
    // A task's agent works in a worktree named by the task's id, so the
    // folder's own name says nothing about the repository — REPORTED as a chat
    // header reading `794addc7-273d-4924-8…`, which looked like the wrong
    // directory. This is what lets the header name the repository instead.
    initRepo();
    const other = join(dir, '..', `${basename(dir)}-wt`);
    run(['worktree', 'add', '-q', '-b', 'feat/elsewhere', other]);
    worktrees.push(other);
    mkdirSync(join(other, 'apps'), { recursive: true });

    expect((await readGitInfo(other)).worktreeOf).toBe(realpathSync(dir));
    // From a subdirectory too: the comparison is against the worktree ROOT.
    expect((await readGitInfo(join(other, 'apps'))).worktreeOf).toBe(
      realpathSync(dir),
    );
    expect((await readGitInfo(dir)).worktreeOf).toBeNull();
  });
});

describe('a folder’s own git config cannot run a program', () => {
  /**
   * `core.fsmonitor` names a PROGRAM git executes on any command that refreshes
   * the index — which is every read in this file. The folder is chosen by the
   * user and its `.git/config` is therefore untrusted input, so pointing the
   * composer's branch chip at a cloned repository would otherwise be enough to
   * run whatever that clone asked for.
   *
   * Driven with a real hook against a real repository, for this file's own
   * stated reason: whether git runs it, and whether `-c` beats the repository's
   * value, are git's behaviour rather than this spec's assumptions about it.
   */
  const armFsmonitor = (): string => {
    const marker = join(dir, '.git', 'fsmonitor-ran');
    const hook = join(dir, '.git', 'fsmonitor-hook.sh');
    // Inside `.git` so arming the trap does not itself dirty the working tree.
    writeFileSync(hook, `#!/bin/sh\n: > ${JSON.stringify(marker)}\n`, {
      mode: 0o755,
    });
    run(['config', 'core.fsmonitor', hook]);
    return marker;
  };

  it('really does run what core.fsmonitor names, absent the refusal', () => {
    // The control. Without it the case below is a false pin: a marker that is
    // never written either way would pass with the refusal deleted.
    initRepo();
    const marker = armFsmonitor();
    run(['status', '--porcelain']);
    expect(existsSync(marker)).toBe(true);
  });

  it('reads a repository without running its fsmonitor program', async () => {
    initRepo();
    const marker = armFsmonitor();

    const info = await readGitInfo(dir);

    expect(info.isRepo).toBe(true);
    expect(info.branch).toBe('main');
    expect(existsSync(marker)).toBe(false);
  });

  it('switches a branch without running it either', async () => {
    initRepo();
    run(['branch', 'feature']);
    const marker = armFsmonitor();

    expect(await switchBranch(dir, 'feature')).toMatchObject({ ok: true });
    expect(existsSync(marker)).toBe(false);
  });
});

describe('a folder’s own FILTER drivers do not run on a read', () => {
  /**
   * A `.gitattributes` line `f.txt filter=evil` plus a `filter.evil.clean`
   * command in the repository's config makes git RUN that command whenever it
   * re-hashes `f.txt` — which a plain `git status` does for a file whose stat
   * data moved. There is no switch that turns filters off, so every driver the
   * REPOSITORY defines is named and emptied (`git-safe-config.ts`).
   *
   * Each case runs its own control first — the same trap under a plain
   * `git status` — so none of them can pass because the trap never fired.
   */
  let scratch = '';

  beforeEach(() => {
    scratch = mkdtempSync(join(tmpdir(), 'geniro-filter-'));
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  /** A program that leaves a marker behind and passes its input through. */
  const filterProgram = (name: string): { program: string; marker: string } => {
    const marker = join(scratch, `${name}-ran`);
    const program = join(scratch, `${name}.sh`);
    writeFileSync(program, `#!/bin/sh\n: > ${JSON.stringify(marker)}\ncat\n`, {
      mode: 0o755,
    });
    return { program, marker };
  };

  /**
   * Moves a file's stat data so the next `status` has to re-hash it — to a
   * DIFFERENT time on every call, since the control's own `status` records the
   * previous one in the index, and a repeat of it would be no change at all.
   */
  let touches = 0;
  const touch = (path: string): void => {
    touches += 1;
    const moved = new Date(Date.UTC(2001, 0, touches));
    utimesSync(path, moved, moved);
  };

  /**
   * `f.txt` committed under `filter=<name>`, the driver armed AFTER the commit
   * (so the committed blob is the raw content), and `f.txt` touched.
   */
  const armRepoFilter = (
    name: string,
    configure: (program: string) => void = (program) =>
      run(['config', `filter.${name}.clean`, program]),
  ): string => {
    initRepo();
    writeFileSync(join(dir, 'f.txt'), 'content\n');
    writeFileSync(join(dir, '.gitattributes'), `f.txt filter=${name}\n`);
    run(['add', '.']);
    run(['commit', '-q', '-m', 'filtered file']);
    const { program, marker } = filterProgram(name);
    configure(program);
    touch(join(dir, 'f.txt'));
    return marker;
  };

  /** The control: plain git really does run it. Leaves the file re-touched. */
  const expectPlainGitRunsIt = (marker: string, file = 'f.txt'): void => {
    run(['status', '--porcelain']);
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);
    touch(join(dir, file));
  };

  it('reads a repository without running its clean filter — a REQUIRED one included', async () => {
    const marker = armRepoFilter('evil', (program) => {
      run(['config', 'filter.evil.clean', program]);
      // `required` is what git-lfs and git-crypt set. An emptied command on a
      // required driver makes `status` die, which would read as dirty below.
      run(['config', 'filter.evil.required', 'true']);
    });
    expectPlainGitRunsIt(marker);

    const info = await readGitInfo(dir);

    expect(existsSync(marker)).toBe(false);
    expect(info).toMatchObject({ isRepo: true, branch: 'main', dirty: false });
  });

  it('stamps a repository without running its clean filter', async () => {
    const marker = armRepoFilter('evil');
    expectPlainGitRunsIt(marker);

    const stamp = await readGitStamp(dir);

    expect(existsSync(marker)).toBe(false);
    expect(stamp.dirty).toBe(false);
  });

  it('neutralises a driver the repository pulls in through an include', async () => {
    // An include reports the scope of the file that included it, so a driver
    // laundered through `include.path` is still the REPOSITORY's.
    const marker = armRepoFilter('included', (program) => {
      const included = join(scratch, 'included.cfg');
      writeFileSync(
        included,
        `[filter "included"]\n\tclean = ${JSON.stringify(program)}\n`,
      );
      run(['config', 'include.path', included]);
    });
    expectPlainGitRunsIt(marker);

    await readGitInfo(dir);

    expect(existsSync(marker)).toBe(false);
  });

  it('does not run a filter a checked-out SUBMODULE defines for itself', async () => {
    // The discovery reads the PARENT's config, and `status` walks into every
    // checked-out submodule and runs `status` there, under the submodule's own.
    const source = join(scratch, 'sub-source');
    run(['init', '-b', 'main', '-q', source], tmpdir());
    run(['config', 'user.email', 'test@example.com'], source);
    run(['config', 'user.name', 'Test'], source);
    writeFileSync(join(source, 's.txt'), 'sub content\n');
    writeFileSync(join(source, '.gitattributes'), 's.txt filter=subevil\n');
    run(['add', '.'], source);
    run(['commit', '-q', '-m', 'sub'], source);
    initRepo();
    run([
      '-c',
      'protocol.file.allow=always',
      'submodule',
      'add',
      '-q',
      source,
      'sub',
    ]);
    run(['commit', '-q', '-m', 'add the submodule']);
    const { program, marker } = filterProgram('subevil');
    run(['config', 'filter.subevil.clean', program], join(dir, 'sub'));
    touch(join(dir, 'sub', 's.txt'));
    expectPlainGitRunsIt(marker, join('sub', 's.txt'));

    const info = await readGitInfo(dir);

    expect(existsSync(marker)).toBe(false);
    expect(info.isRepo).toBe(true);
  });

  it('refuses to read a repository whose driver name `-c` cannot address', async () => {
    // `git -c` splits at the FIRST `=`, so `-c filter.x=y.clean=` sets a key
    // named `filter.x` and neutralises nothing. Measured: the driver ran.
    const marker = armRepoFilter('x=y');
    expectPlainGitRunsIt(marker);

    const info = await readGitInfo(dir);

    expect(existsSync(marker)).toBe(false);
    expect(info.isRepo).toBe(false);
  });

  it('still runs a filter the USER configured globally — git-lfs’s is the common one', async () => {
    // The scope decision, pinned in the direction it chose: a driver in the
    // user's own `~/.gitconfig` is a program they installed, and emptying it
    // would make every touched LFS file read as modified here while their own
    // terminal calls the tree clean.
    const globalConfig = join(scratch, 'global.gitconfig');
    const previous = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = globalConfig;
    try {
      const marker = armRepoFilter('lfsish', (program) =>
        writeFileSync(
          globalConfig,
          `[filter "lfsish"]\n\tclean = ${JSON.stringify(program)}\n`,
        ),
      );

      await readGitInfo(dir);

      expect(existsSync(marker)).toBe(true);
    } finally {
      if (previous === undefined) {
        delete process.env.GIT_CONFIG_GLOBAL;
      } else {
        process.env.GIT_CONFIG_GLOBAL = previous;
      }
    }
  });
});

describe('countChangedFiles', () => {
  it('counts every changed and untracked file of the checkout from a folder inside it, though git is set to hide untracked ones', async () => {
    initRepo();
    run(['config', 'status.showUntrackedFiles', 'no']);
    expect(await countChangedFiles(dir)).toBe(0);
    writeFileSync(join(dir, 'README.md'), 'edited\n');
    mkdirSync(join(dir, 'drafts'));
    writeFileSync(join(dir, 'drafts', 'a.txt'), 'a\n');
    writeFileSync(join(dir, 'drafts', 'b.txt'), 'b\n');

    expect(await countChangedFiles(join(dir, 'drafts'))).toBe(3);
  });

  it('answers null, never 0, where git could not say', async () => {
    expect(await countChangedFiles(dir)).toBeNull();
  });
});

describe('readGitStamp', () => {
  it('answers both fields null for a plain folder', async () => {
    // NOT `dirty: false`, which is what `readGitInfo` answers here and would be
    // the wrong reading for a record: this stamp is what a diff view later
    // measures against, so "nobody looked" must stay distinguishable from "the
    // tree was clean".
    expect(await readGitStamp(dir)).toEqual({ sha: null, dirty: null });
  });

  it('stamps the commit the folder is on, and reports a clean tree', async () => {
    initRepo();

    // Against git's OWN answer rather than a sha this spec wrote: the point is
    // that the stamp names the commit actually checked out.
    expect(await readGitStamp(dir)).toEqual({
      sha: run(['rev-parse', 'HEAD']),
      dirty: false,
    });
  });

  it('reports an uncommitted change as dirty', async () => {
    initRepo();
    writeFileSync(join(dir, 'README.md'), 'edited\n');

    expect((await readGitStamp(dir)).dirty).toBe(true);
  });

  it('reports a file that was created and never added as dirty', async () => {
    // The case the diff view exists to include: an untracked file is invisible
    // to `git diff <sha>`, so if the stamp did not see it either, work the user
    // had in flight before the chat would be reported as the agent's.
    initRepo();
    writeFileSync(join(dir, 'scratch.txt'), 'notes\n');

    expect((await readGitStamp(dir)).dirty).toBe(true);
  });

  it('stamps a detached HEAD, which has a commit even with no branch', async () => {
    // There is no branch to name here. A commit there certainly is, and it is
    // the whole of what this reads.
    initRepo();
    run(['checkout', '-q', '--detach']);

    expect((await readGitStamp(dir)).sha).toBe(run(['rev-parse', 'HEAD']));
  });

  it('answers null rather than a sha for a repository with no commits', async () => {
    // `rev-parse HEAD` fails outright on an unborn branch. A chat opened in a
    // fresh `git init` is a real case, and it must cost the stamp rather than
    // the chat — the daemon's schema refuses anything that is not a commit id.
    run(['init', '-b', 'main', '-q', dir], tmpdir());

    expect(await readGitStamp(dir)).toEqual({ sha: null, dirty: false });
  });
});

describe('readGitHead', () => {
  it('answers null for a plain folder', async () => {
    expect(await readGitHead(dir)).toBeNull();
  });

  it('names the repository root and branch, from a subfolder too', async () => {
    // The root rather than the folder: a thread in a subfolder measures the
    // same repository-wide changes as one at the root, so both key one series.
    initRepo();
    run(['checkout', '-q', '-b', 'feat/head']);
    mkdirSync(join(dir, 'apps', 'ui'), { recursive: true });

    const root = run(['rev-parse', '--show-toplevel']);
    expect(await readGitHead(join(dir, 'apps', 'ui'))).toEqual({
      root,
      branch: 'feat/head',
    });
  });

  it('names the root of a repository whose path holds a newline', async () => {
    // git prints the top level unquoted, so splitting its output on every newline read
    // such a path as a root, a commit and a branch, and measured nothing.
    const parent = dir;
    dir = join(parent, 'odd\nname');
    mkdirSync(dir);
    try {
      initRepo();
      expect(await readGitHead(dir)).toEqual({
        root: realpathSync(dir),
        branch: 'main',
      });
    } finally {
      dir = parent;
    }
  });

  it('names no branch on a detached HEAD', async () => {
    initRepo();
    run(['checkout', '-q', '--detach']);

    expect((await readGitHead(dir))?.branch).toBeNull();
  });

  it('answers null for a repository with no commit to measure against', async () => {
    run(['init', '-b', 'main', '-q', dir], tmpdir());

    expect(await readGitHead(dir)).toBeNull();
  });
});

describe('switchBranch', () => {
  it('switches a clean tree', async () => {
    initRepo();
    run(['branch', 'feat/chips']);

    expect(await switchBranch(dir, 'feat/chips')).toEqual({
      ok: true,
      branch: 'feat/chips',
      error: null,
      dirty: false,
      worktree: null,
    });
    expect(run(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('feat/chips');
  });

  it('switches a branch even when a FILE shares its name', async () => {
    // The regression pin for the guard's argument form. `git checkout <name>`
    // resolves a branch OR a pathspec, and `git checkout -- <name>` is
    // unambiguously the pathspec form: against this repo it would restore the
    // file and leave HEAD on main, silently discarding the edit below.
    initRepo();
    run(['branch', 'release']);
    writeFileSync(join(dir, 'release'), 'committed\n');
    run(['add', '.']);
    run(['commit', '-q', '-m', 'add a file named like the branch']);
    writeFileSync(join(dir, 'release'), 'UNCOMMITTED EDIT\n');
    run(['add', '.']);
    run(['commit', '-q', '-m', 'edit it']);

    const result = await switchBranch(dir, 'release');

    expect(result.ok).toBe(true);
    expect(run(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('release');
  });

  it('refuses a branch another worktree holds, naming that folder', async () => {
    // The reported case: starting a thread on a branch that is checked out in a
    // sibling worktree. git can never do this, and its own refusal is a
    // `fatal:` line the app used to print verbatim.
    initRepo();
    const other = join(dir, '..', `${basename(dir)}-wt`);
    run(['worktree', 'add', '-q', '-b', 'feat/elsewhere', other]);
    worktrees.push(other);

    const result = await switchBranch(dir, 'feat/elsewhere');

    expect(result.ok).toBe(false);
    // The way out, and the whole reason this is a field rather than prose: the
    // renderer offers THIS folder.
    expect(result.worktree).toBe(realpathSync(other));
    expect(result.dirty).toBe(false);
    // Not git's own wording — which is locale-dependent — and no `fatal:`.
    expect(result.error).toContain('feat/elsewhere');
    expect(result.error).not.toContain('fatal');
    expect(run(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
  });

  it('reports the worktree refusal even on a DIRTY tree, and offers no pull', async () => {
    // Ordering matters: committing or pulling cannot make git check a branch
    // out twice, so the dirty refusal — whose whole point is the Pull offer
    // beside it — must not stand in front of this one and hand the user a
    // control that cannot help.
    initRepo();
    const other = join(dir, '..', `${basename(dir)}-wt`);
    run(['worktree', 'add', '-q', '-b', 'feat/elsewhere', other]);
    worktrees.push(other);
    writeFileSync(join(dir, 'README.md'), 'work in progress\n');

    const result = await switchBranch(dir, 'feat/elsewhere');

    expect(result.worktree).toBe(realpathSync(other));
    expect(result.dirty).toBe(false);
  });

  it('refuses over uncommitted changes and leaves the branch alone', async () => {
    initRepo();
    run(['branch', 'feat/chips']);
    writeFileSync(join(dir, 'README.md'), 'work in progress\n');

    const result = await switchBranch(dir, 'feat/chips');

    expect(result.ok).toBe(false);
    expect(result.error).toContain('Uncommitted changes');
    // The refusal names itself as the DIRTY one, which is what earns it a
    // warning tone and the Pull offer rather than a red error strip.
    expect(result.dirty).toBe(true);
    expect(result.branch).toBe('main');
    // The guard's whole purpose: the tree is untouched.
    expect(run(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
    expect(run(['status', '--porcelain'])).toContain('README.md');
  });

  it('is a no-op when already on the branch, dirty tree or not', async () => {
    // Re-picking the current row must not be refused — nothing would move.
    initRepo();
    writeFileSync(join(dir, 'README.md'), 'work in progress\n');

    expect(await switchBranch(dir, 'main')).toEqual({
      ok: true,
      branch: 'main',
      error: null,
      dirty: false,
      worktree: null,
    });
  });

  it('surfaces git’s own message for a branch that does not exist', async () => {
    initRepo();

    const result = await switchBranch(dir, 'nope');

    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    expect(run(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
  });

  it('refuses a non-repo folder', async () => {
    expect(await switchBranch(dir, 'main')).toEqual({
      ok: false,
      branch: null,
      error: 'Not a git repository',
      dirty: false,
      worktree: null,
    });
  });
});

describe('a switch the repository makes slow or fails', () => {
  /** `feature` holds one file whose checkout runs a filter taking `seconds`. */
  function slowFeature(seconds: number): void {
    initRepo();
    run(['checkout', '-q', '-b', 'feature']);
    writeFileSync(join(dir, '.gitattributes'), '*.bin filter=slow\n');
    writeFileSync(join(dir, 'big.bin'), 'x\n');
    run(['add', '.']);
    run(['commit', '-q', '-m', 'feature']);
    run(['checkout', '-q', 'main']);
    run(['config', 'filter.slow.clean', 'cat']);
    run(['config', 'filter.slow.smudge', `sleep ${seconds}; cat`]);
  }

  it('waits for a checkout that takes longer than the chip may', async () => {
    slowFeature(6);

    expect(await switchBranch(dir, 'feature')).toEqual({
      ok: true,
      branch: 'feature',
      error: null,
      dirty: false,
      worktree: null,
    });
    expect(run(['status', '--porcelain'])).toBe('');
  });

  it('says in words that a checkout ran out of time and where the folder is', async () => {
    slowFeature(5);

    const result = await switchBranch(dir, 'feature', 500);

    expect(result.ok).toBe(false);
    expect(result.branch).toBe('main');
    expect(result.error).toContain('took too long and was stopped');
    expect(result.error).toContain('still on main');
  });

  it('reports the branch the folder is on when only the hook after it failed', async () => {
    initRepo();
    run(['branch', 'dev']);
    const hook = join(dir, '.git', 'hooks', 'post-checkout');
    mkdirSync(join(dir, '.git', 'hooks'), { recursive: true });
    writeFileSync(hook, '#!/bin/sh\nexit 3\n');
    chmodSync(hook, 0o755);

    const result = await switchBranch(dir, 'dev');

    expect(result.ok).toBe(true);
    expect(result.branch).toBe('dev');
    expect(result.error).toBe(
      "Switched to dev, but this repository's post-checkout hook failed",
    );
    expect(run(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('dev');
  });
});

describe('pullBranch', () => {
  /**
   * A real upstream: an `origin` repo with a second commit in it, and `dir`
   * cloned off it and one commit behind. Real repositories throughout, for the
   * reason at the top of this file — what is under test is git's own behaviour
   * when a fast-forward meets a dirty tree, and a mocked `execFile` would only
   * replay this file's guess about it.
   */
  let origin = '';

  function initClone(): void {
    origin = mkdtempSync(join(tmpdir(), 'geniro-git-origin-'));
    run(['init', '-b', 'main', '-q', origin], tmpdir());
    run(['config', 'user.email', 'test@example.com'], origin);
    run(['config', 'user.name', 'Test'], origin);
    writeFileSync(join(origin, 'README.md'), 'hello\n');
    run(['add', '.'], origin);
    run(['commit', '-q', '-m', 'init'], origin);
    // Clone into the ALREADY-CREATED temp dir, which git only allows when it is
    // empty — it is, `beforeEach` just made it.
    run(['clone', '-q', origin, dir], tmpdir());
    run(['config', 'user.email', 'test@example.com']);
    run(['config', 'user.name', 'Test']);
  }

  /** One more commit on the upstream, so the clone is a fast-forward behind. */
  function advanceOrigin(): void {
    writeFileSync(join(origin, 'UPSTREAM.md'), 'from the remote\n');
    run(['add', '.'], origin);
    run(['commit', '-q', '-m', 'upstream moved'], origin);
  }

  afterEach(() => {
    if (origin !== '') {
      rmSync(origin, { recursive: true, force: true });
      origin = '';
    }
  });

  it('fast-forwards a clean clone', async () => {
    initClone();
    advanceOrigin();

    expect(await pullBranch(dir)).toEqual({
      ok: true,
      branch: 'main',
      error: null,
      stashLeft: null,
    });
    expect(run(['log', '-1', '--format=%s'])).toBe('upstream moved');
  });

  it('keeps uncommitted work across the pull — the whole point of the button', async () => {
    // The reported ask, in one case: the branch moves AND the edits are still
    // there afterwards. A pull that quietly stashed them and left them stashed
    // would look exactly like the work had been destroyed.
    initClone();
    advanceOrigin();
    writeFileSync(join(dir, 'README.md'), 'work in progress\n');
    writeFileSync(join(dir, 'NEW.md'), 'not even added yet\n');

    const result = await pullBranch(dir);

    expect(result).toEqual({
      ok: true,
      branch: 'main',
      error: null,
      stashLeft: null,
    });
    expect(run(['log', '-1', '--format=%s'])).toBe('upstream moved');
    const status = run(['status', '--porcelain']);
    expect(status).toContain('README.md');
    // `--include-untracked`, so a file the user had not added yet comes back
    // too. Without it the pull silently swallows brand-new files.
    expect(status).toContain('NEW.md');
    expect(run(['stash', 'list'])).toBe('');
  });

  it('puts the work back even when the pull itself is refused', async () => {
    // The one outcome this must never produce is hidden work: stash, fail,
    // walk away. Diverging the clone makes `--ff-only` refuse for real.
    initClone();
    advanceOrigin();
    writeFileSync(join(dir, 'LOCAL.md'), 'a local commit\n');
    run(['add', '.']);
    run(['commit', '-q', '-m', 'diverge']);
    writeFileSync(join(dir, 'README.md'), 'work in progress\n');

    const result = await pullBranch(dir);

    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    expect(result.stashLeft).toBeNull();
    expect(run(['status', '--porcelain'])).toContain('README.md');
    expect(run(['stash', 'list'])).toBe('');
  });

  it('says a branch with no remote pair has nothing to pull', async () => {
    initClone();
    run(['checkout', '-q', '-b', 'local-only']);
    writeFileSync(join(dir, 'README.md'), 'work in progress\n');

    expect(await pullBranch(dir)).toEqual({
      ok: false,
      branch: 'local-only',
      error: 'local-only has no remote branch to pull from',
      stashLeft: null,
    });
    expect(run(['status', '--porcelain'])).toContain('README.md');
  });

  /** Another worktree of the clone, holding work its agent is about to stash. */
  function agentWorktree(): string {
    const other = `${dir}-agent`;
    run(['worktree', 'add', '-q', '-b', 'agent', other]);
    worktrees.push(other);
    writeFileSync(join(other, 'AGENT.md'), 'the agent’s work\n');
    return other;
  }

  /** An executable script beside the clone, removed with it. */
  function script(name: string, body: string): string {
    const bin = `${dir}-bin`;
    mkdirSync(bin, { recursive: true });
    worktrees.push(bin);
    const path = join(bin, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o755);
    return bin;
  }

  it('restores its own work when another worktree stashes during the pull', async () => {
    initClone();
    advanceOrigin();
    const other = agentWorktree();
    const bin = script(
      'upload-pack',
      `unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX GIT_CONFIG_PARAMETERS
git -C '${other}' stash push -q -u -m agent
exec git-upload-pack "$@"`,
    );
    run(['config', 'remote.origin.uploadpack', join(bin, 'upload-pack')]);
    writeFileSync(join(dir, 'MINE.md'), 'work in progress\n');

    expect((await pullBranch(dir)).ok).toBe(true);

    expect(existsSync(join(dir, 'MINE.md'))).toBe(true);
    expect(existsSync(join(dir, 'AGENT.md'))).toBe(false);
    expect(run(['stash', 'list'])).toMatch(/^stash@\{0\}: On agent: agent$/);
  });

  it('never loses an entry another worktree stashes just before its own is dropped', async () => {
    initClone();
    advanceOrigin();
    const other = agentWorktree();
    const real = join(run(['--exec-path']), 'git');
    const bin = script(
      'git',
      `case "$*" in *"stash drop"*) '${real}' -C '${other}' stash push -q -u -m agent;; esac
exec '${real}' "$@"`,
    );
    writeFileSync(join(dir, 'MINE.md'), 'work in progress\n');
    vi.stubEnv('PATH', `${bin}:${process.env.PATH}`);
    try {
      expect((await pullBranch(dir)).ok).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }

    expect(existsSync(join(dir, 'MINE.md'))).toBe(true);
    expect(run(['stash', 'list'])).toContain('On agent: agent');
  });

  it('refuses a folder that is not a repository', async () => {
    expect(await pullBranch(dir)).toEqual({
      ok: false,
      branch: null,
      error: 'Not a git repository',
      stashLeft: null,
    });
  });

  it('refuses a detached HEAD rather than guessing which ref to pull', async () => {
    initClone();
    run(['checkout', '-q', '--detach', 'HEAD']);

    const result = await pullBranch(dir);

    expect(result.ok).toBe(false);
    expect(result.error).toContain('Detached HEAD');
  });

  it('aborts rather than pulling when the stash push itself fails', async () => {
    // `git stash push` refuses outright on unmerged paths ("needs merge"),
    // which is a real, reproducible way to make the push itself fail without
    // mocking or racing a timeout. A merge conflict is unrelated to the
    // remote — it only needs to leave the tree dirty via unmerged entries.
    initClone();
    run(['checkout', '-q', '-b', 'feature']);
    writeFileSync(join(dir, 'README.md'), 'feature change\n');
    run(['commit', '-q', '-am', 'feature change']);
    run(['checkout', '-q', 'main']);
    writeFileSync(join(dir, 'README.md'), 'main change\n');
    run(['commit', '-q', '-am', 'main change']);
    runIgnoringFailure(['merge', 'feature', '-q']);
    expect(run(['status', '--porcelain'])).toContain('UU README.md');

    const result = await pullBranch(dir);

    expect(result.ok).toBe(false);
    expect(result.stashLeft).toBeNull();
    // The stash push's OWN reason, not `git pull`'s — which would read
    // "Pulling is not possible…" and only appears if the code went on to run
    // `pull` after a stash push it never checked the result of.
    //
    // Matched across every form the refusal is known to take, rather than
    // pinned to one: git 2.43 refuses on STDOUT ("README.md: needs merge")
    // with an EMPTY stderr, so `runGit` falls back to its own "git stash
    // failed", while newer git writes "could not write index" to stderr and
    // that is what surfaces. Pinning either literal passes on one machine and
    // fails on the other while this behaviour is perfectly correct.
    //
    // An alternation and not a negative assertion, which is the version this
    // replaced: `not.toContain('Pulling is not possible')` holds on reverted
    // code the moment git rewords that sentence, so it would stop pinning
    // anything without ever going red. The two structural assertions below
    // cannot cover for it either — they hold on both sides of the guard.
    expect(result.error).toMatch(
      /git stash failed|needs merge|could not write index/i,
    );
    // The tree is exactly as it was left by the conflict — nothing was moved
    // aside, and no fast-forward was attempted against it.
    expect(run(['status', '--porcelain'])).toContain('UU README.md');
    expect(run(['stash', 'list'])).toBe('');
  });

  it('pops only its own entry, leaving an earlier unrelated stash in place', async () => {
    // The pull's own entry is what
    // gets identified and popped, and an entry it did not push (however it
    // got there — a concurrent writer being the case that motivates the
    // check) is never touched.
    initClone();
    advanceOrigin();
    writeFileSync(join(dir, 'OTHER.md'), 'somebody else’s work\n');
    run(['add', '.']);
    run(['stash', 'push', '--message', 'not this pull']);
    expect(run(['stash', 'list'])).toContain('not this pull');

    writeFileSync(join(dir, 'README.md'), 'work in progress\n');

    const result = await pullBranch(dir);

    expect(result).toEqual({
      ok: true,
      branch: 'main',
      error: null,
      stashLeft: null,
    });
    // This pull's own change came back…
    expect(run(['status', '--porcelain'])).toContain('README.md');
    // …and the unrelated entry beneath it was left alone, never popped into
    // the tree.
    const stashList = run(['stash', 'list']);
    expect(stashList).toContain('not this pull');
    expect(run(['status', '--porcelain'])).not.toContain('OTHER.md');
  });
});

describe('carryChangesToBranch', () => {
  it('switches a dirty tree and brings the work along, untracked files too', async () => {
    // The reported ask: the switch the dirty guard refused, done without
    // losing the work — it lands on the PICKED branch, not the one left.
    initRepo();
    run(['branch', 'dev']);
    writeFileSync(join(dir, 'README.md'), 'work in progress\n');
    writeFileSync(join(dir, 'NEW.md'), 'not even added yet\n');

    expect(await carryChangesToBranch(dir, 'dev')).toEqual({
      ok: true,
      branch: 'dev',
      error: null,
      stashLeft: null,
    });
    expect(run(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('dev');
    const status = run(['status', '--porcelain']);
    expect(status).toContain('README.md');
    expect(status).toContain('NEW.md');
    expect(run(['stash', 'list'])).toBe('');
  });

  it('keeps what was staged staged, beside what was not', async () => {
    initRepo();
    run(['branch', 'dev']);
    writeFileSync(join(dir, 'README.md'), 'staged\n');
    run(['add', 'README.md']);
    writeFileSync(join(dir, 'README.md'), 'staged\nand more\n');
    writeFileSync(join(dir, 'NEW.md'), 'staged too\n');
    run(['add', 'NEW.md']);

    expect((await carryChangesToBranch(dir, 'dev')).ok).toBe(true);

    expect(run(['status', '--porcelain']).split('\n')).toEqual([
      'A  NEW.md',
      'MM README.md',
    ]);
    expect(run(['show', ':README.md'])).toBe('staged');
    expect(run(['stash', 'list'])).toBe('');
  });

  it('brings the files back unstaged when the staged half will not go back', async () => {
    initRepo();
    writeFileSync(join(dir, 'README.md'), 'one\ntwo\nthree\nfour\n');
    run(['commit', '-q', '-am', 'lines']);
    run(['checkout', '-q', '-b', 'dev']);
    writeFileSync(join(dir, 'README.md'), 'one\ntwo\nthree\nfour on dev\n');
    run(['commit', '-q', '-am', 'dev edit']);
    run(['checkout', '-q', 'main']);
    writeFileSync(join(dir, 'README.md'), 'one here\ntwo\nthree\nfour\n');
    run(['add', 'README.md']);

    const result = await carryChangesToBranch(dir, 'dev');

    expect(result.stashLeft).toBeNull();
    expect(run(['stash', 'list'])).toBe('');
    expect(run(['show', 'HEAD:README.md'])).toContain('four on dev');
    expect(run(['diff', 'HEAD', '--', 'README.md'])).toContain('+one here');
  });

  it('switches a clean tree without stashing anything', async () => {
    initRepo();
    run(['branch', 'dev']);

    const result = await carryChangesToBranch(dir, 'dev');

    expect(result.ok).toBe(true);
    expect(run(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('dev');
    expect(run(['stash', 'list'])).toBe('');
  });

  it('puts the work back where it was when the switch itself fails', async () => {
    initRepo();
    writeFileSync(join(dir, 'README.md'), 'work in progress\n');

    const result = await carryChangesToBranch(dir, 'nope');

    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    expect(result.branch).toBe('main');
    expect(result.stashLeft).toBeNull();
    expect(run(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
    expect(run(['status', '--porcelain'])).toContain('README.md');
    expect(run(['stash', 'list'])).toBe('');
  });

  it('keeps the stash and says where when the work cannot be restored there', async () => {
    // `dev` changed the same line the uncommitted edit did, so the pop
    // conflicts: the branch moved, and the work must stay reachable.
    initRepo();
    run(['checkout', '-q', '-b', 'dev']);
    writeFileSync(join(dir, 'README.md'), 'dev version\n');
    run(['commit', '-q', '-am', 'dev edit']);
    run(['checkout', '-q', 'main']);
    writeFileSync(join(dir, 'README.md'), 'work in progress\n');

    const result = await carryChangesToBranch(dir, 'dev');

    expect(result.ok).toBe(false);
    expect(result.branch).toBe('dev');
    expect(result.stashLeft).toBe('stash@{0}');
    expect(result.error).toContain('kept in stash@{0}');
    expect(run(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('dev');
    expect(run(['stash', 'list'])).toContain('geniro: bring changes along');
  });

  it('refuses a branch another worktree holds before moving anything', async () => {
    initRepo();
    const other = join(dir, '..', `${basename(dir)}-wt`);
    run(['worktree', 'add', '-q', '-b', 'feat/elsewhere', other]);
    worktrees.push(other);
    writeFileSync(join(dir, 'README.md'), 'work in progress\n');

    const result = await carryChangesToBranch(dir, 'feat/elsewhere');

    expect(result.ok).toBe(false);
    expect(result.error).toContain(
      'checked out in another copy of this repository',
    );
    expect(run(['stash', 'list'])).toBe('');
    expect(run(['status', '--porcelain'])).toContain('README.md');
  });

  it('refuses a folder that is not a repository', async () => {
    expect(await carryChangesToBranch(dir, 'main')).toEqual({
      ok: false,
      branch: null,
      error: 'Not a git repository',
      stashLeft: null,
    });
  });
});
