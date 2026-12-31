import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
}));

import {
  cleanRepoAt,
  git,
  makeFixtureRepo,
  registerRowIn,
  removeFixtureRepo,
  TIMEOUT_MS,
} from './__tests__/worktree-service-repo';
import {
  prepareWorktree,
  pruneDeletedCardWorktree,
  pruneWorktreeForTask,
  readRegistry,
  settleFinishedWorktree,
  settleWorktreeForTask,
} from './worktree-service';

let repo: string;

const registerRow = (path: string): void =>
  registerRowIn(mocks.userData, repo, path);

beforeEach(() => {
  const fixture = makeFixtureRepo();
  mocks.userData = fixture.userData;
  repo = fixture.repo;
});

afterEach(() => {
  removeFixtureRepo({ userData: mocks.userData, repo });
});

describe('pruneWorktreeForTask', () => {
  it(
    'removes the worktree it made, and says so',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });

      await expect(pruneWorktreeForTask('t1')).resolves.toBe(true);

      expect(existsSync(made.path)).toBe(false);
      expect(readRegistry()).toEqual([]);
      expect(git(repo, 'worktree', 'list', '--porcelain')).not.toContain(
        made.path,
      );
    },
    TIMEOUT_MS,
  );

  it(
    'keeps the BRANCH, which is where the agent’s work is',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      writeFileSync(join(made.path, 'work.txt'), 'done\n');
      git(made.path, 'add', '.');
      git(made.path, 'commit', '-m', 'the agent’s work');

      await pruneWorktreeForTask('t1');

      // Removing the workspace must never destroy the commits made in it.
      expect(git(repo, 'branch', '--list', 'geniro/task-t1')).toContain(
        'geniro/task-t1',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'KEEPS a worktree holding uncommitted work',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      writeFileSync(join(made.path, 'unsaved.txt'), 'the only copy\n');

      // An agent that finished without committing has left the only copy of
      // its work in here.
      await expect(pruneWorktreeForTask('t1')).resolves.toBe(false);
      expect(existsSync(join(made.path, 'unsaved.txt'))).toBe(true);
      expect(readRegistry()).toHaveLength(1);
    },
    TIMEOUT_MS,
  );

  it(
    'KEEPS new files the user’s git is configured not to show',
    async () => {
      git(repo, 'config', 'status.showUntrackedFiles', 'no');
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      writeFileSync(join(made.path, 'unsaved.txt'), 'the only copy\n');

      await expect(pruneWorktreeForTask('t1')).resolves.toBe(false);

      expect(existsSync(join(made.path, 'unsaved.txt'))).toBe(true);
    },
    TIMEOUT_MS,
  );

  it('answers false for a task this app never made a worktree for', async () => {
    await expect(pruneWorktreeForTask('never')).resolves.toBe(false);
  });

  it(
    'leaves the project folder, its changes and its branch alone when a card that worked there ends',
    async () => {
      await prepareWorktree({ taskId: 'other', folder: repo });
      writeFileSync(join(repo, 'unsaved.txt'), 'the user’s own\n');
      const before = git(repo, 'status', '--porcelain');
      const head = git(repo, 'rev-parse', '--abbrev-ref', 'HEAD', 'HEAD');

      await expect(pruneWorktreeForTask('t1')).resolves.toBe(false);
      await settleWorktreeForTask('t1');
      await settleFinishedWorktree('t1', async (ids) => new Set(ids));

      expect(readFileSync(join(repo, 'unsaved.txt'), 'utf8')).toBe(
        'the user’s own\n',
      );
      expect(git(repo, 'status', '--porcelain')).toBe(before);
      expect(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD', 'HEAD')).toBe(head);
    },
    TIMEOUT_MS,
  );

  it(
    'KEEPS a clean worktree on a DETACHED HEAD, whose commits nothing else reaches',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      git(made.path, 'checkout', '-q', '--detach');
      writeFileSync(join(made.path, 'orphan.txt'), 'only on HEAD\n');
      git(made.path, 'add', '.');
      git(made.path, 'commit', '-q', '-m', 'reachable from HEAD alone');

      await expect(pruneWorktreeForTask('t1')).resolves.toBe(false);

      expect(existsSync(join(made.path, 'orphan.txt'))).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    'never deletes a registry path that sits OUTSIDE the worktrees directory',
    async () => {
      // The registry is a plain JSON file in the userData dir, and it is the ONLY
      // thing that authorizes a delete. `readRegistry` checks that its fields are
      // strings and nothing more, so a row whose `path` names somewhere else —
      // corrupted, hand-edited, or written by an older build with a different
      // layout — would point `rmSync(recursive, force)` at that path instead.
      //
      // It is a CLEAN CHECKOUT deliberately: git can answer for it, so the
      // dirty guard passes and containment is the only thing left standing.
      // The property is what is pinned rather than one guard's site — it is
      // checked at the lookup AND again at the delete — so this goes red when
      // the bound is gone, not when it moves.
      const outside = join(mocks.userData, 'not-a-worktree');
      cleanRepoAt(outside, 'precious.txt');
      registerRow(outside);

      await expect(pruneWorktreeForTask('t1')).resolves.toBe(false);

      expect(existsSync(join(outside, 'precious.txt'))).toBe(true);
      // The row is dropped rather than retried forever — it names a path this
      // app will never act on.
      expect(readRegistry()).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    'never follows a SYMLINK out of the worktrees directory',
    async () => {
      // A lexical prefix test is satisfied by this row: the string does begin
      // with the worktrees root. `resolve()` does not follow links, so only the
      // one-segment rule — a real worktree is `<root>/<taskId>` and nothing
      // deeper — keeps the delete off the link's target.
      const target = join(mocks.userData, 'elsewhere');
      cleanRepoAt(join(target, 'inner'), 'precious.txt');
      const root = join(mocks.userData, 'worktrees');
      mkdirSync(root, { recursive: true });
      symlinkSync(target, join(root, 'link'));
      registerRow(join(root, 'link', 'inner'));

      await expect(pruneWorktreeForTask('t1')).resolves.toBe(false);

      expect(existsSync(join(target, 'inner', 'precious.txt'))).toBe(true);
    },
    TIMEOUT_MS,
  );
});

describe('pruneDeletedCardWorktree', () => {
  it(
    'keeps the worktree of a deleted card an agent still works in, and removes it once the daemon calls it free',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });

      await expect(
        pruneDeletedCardWorktree('t1', async () => new Set<string>()),
      ).resolves.toBe(false);
      await expect(
        pruneDeletedCardWorktree('t1', async () => null),
      ).resolves.toBe(false);
      await expect(
        pruneDeletedCardWorktree('t1', async () => {
          throw new Error('daemon gone');
        }),
      ).resolves.toBe(false);
      expect(existsSync(made.path)).toBe(true);

      await expect(
        pruneDeletedCardWorktree('t1', async (ids) => new Set(ids)),
      ).resolves.toBe(true);
      expect(existsSync(made.path)).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'asks the daemon and removes in one turn, so nobody is handed the worktree between the two',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      let answer: (finished: ReadonlySet<string>) => void = () => undefined;
      const pruned = pruneDeletedCardWorktree(
        't1',
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const handed = prepareWorktree({ taskId: 't1', folder: repo });
      const first = await Promise.race([
        handed,
        new Promise<null>((resolve) => {
          setTimeout(() => resolve(null), 300);
        }),
      ]);
      answer(new Set(['t1']));

      await expect(pruned).resolves.toBe(true);
      expect(first).toBeNull();
      expect((await handed).reused).toBe(false);
      expect(existsSync(made.path)).toBe(true);
    },
    TIMEOUT_MS,
  );
});

describe('settleFinishedWorktree', () => {
  it(
    'keeps the worktree when the daemon no longer calls the card finished, or cannot answer',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });

      await expect(
        settleFinishedWorktree('t1', async () => new Set<string>()),
      ).resolves.toEqual({
        removed: false,
        committed: false,
        kept: null,
      });
      await expect(
        settleFinishedWorktree('t1', async () => null),
      ).resolves.toEqual({
        removed: false,
        committed: false,
        kept: null,
      });
      await expect(
        settleFinishedWorktree('t1', async () => {
          throw new Error('daemon gone');
        }),
      ).resolves.toEqual({
        removed: false,
        committed: false,
        kept: null,
      });

      expect(existsSync(made.path)).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    'removes it once the daemon says, right then, that the card is finished',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      const asked: string[][] = [];

      await expect(
        settleFinishedWorktree('t1', async (ids) => {
          asked.push(ids);
          return new Set(ids);
        }),
      ).resolves.toEqual({ removed: true, committed: false, kept: null });

      expect(asked).toEqual([['t1']]);
      expect(existsSync(made.path)).toBe(false);
    },
    TIMEOUT_MS,
  );
});

describe('settleWorktreeForTask', () => {
  it(
    'COMMITS what the agent left, then removes the worktree',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      writeFileSync(join(made.path, 'work.txt'), 'the agent wrote this\n');

      await expect(settleWorktreeForTask('t1')).resolves.toEqual({
        removed: true,
        committed: true,
        kept: null,
      });

      // The whole justification for removing a dirty worktree: the work is on
      // the branch, which is never removed with it.
      expect(git(repo, 'show', 'geniro/task-t1:work.txt')).toBe(
        'the agent wrote this\n',
      );
      expect(existsSync(made.path)).toBe(false);
      expect(readRegistry()).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    'removes a CLEAN worktree without putting an empty commit on the branch',
    async () => {
      await prepareWorktree({ taskId: 't1', folder: repo });
      const before = git(repo, 'rev-parse', 'geniro/task-t1').trim();

      await expect(settleWorktreeForTask('t1')).resolves.toEqual({
        removed: true,
        committed: false,
        kept: null,
      });

      // A rescue commit on every finished task would say nothing happened, on
      // every branch where nothing did.
      expect(git(repo, 'rev-parse', 'geniro/task-t1').trim()).toBe(before);
    },
    TIMEOUT_MS,
  );

  it(
    'KEEPS the worktree with a file written after its unsaved work was committed',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      writeFileSync(join(made.path, 'unsaved.txt'), 'work\n');
      mkdirSync(join(repo, '.git', 'hooks'), { recursive: true });
      writeFileSync(
        join(repo, '.git', 'hooks', 'post-commit'),
        '#!/bin/sh\necho more > next.txt\n',
        { mode: 0o755 },
      );

      await expect(settleWorktreeForTask('t1')).resolves.toEqual({
        removed: false,
        committed: true,
        kept: 'its files changed while it was being put away',
      });

      expect(readFileSync(join(made.path, 'next.txt'), 'utf8')).toBe('more\n');
      expect(readRegistry()).toHaveLength(1);
    },
    TIMEOUT_MS,
  );

  it(
    'removes a clean worktree of a repository that names a submodule nobody checked out',
    async () => {
      const head = git(repo, 'rev-parse', 'HEAD').trim();
      git(repo, 'update-index', '--add', '--cacheinfo', `160000,${head},lib`);
      git(repo, 'commit', '-q', '-m', 'name a submodule');
      const made = await prepareWorktree({ taskId: 't1', folder: repo });

      await expect(settleWorktreeForTask('t1')).resolves.toMatchObject({
        removed: true,
      });
      expect(existsSync(made.path)).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'KEEPS the worktree when the repository refuses the commit',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      writeFileSync(join(made.path, 'work.txt'), 'the only copy\n');
      // A worktree shares its repository's hooks, and this app runs them
      // rather than passing `--no-verify`. A repository whose hooks reject an
      // agent's half-finished tree must therefore keep the directory: it is
      // the only place that work still exists.
      mkdirSync(join(repo, '.git', 'hooks'));
      const hook = join(repo, '.git', 'hooks', 'pre-commit');
      writeFileSync(hook, '#!/bin/sh\nexit 1\n');
      chmodSync(hook, 0o755);

      await expect(settleWorktreeForTask('t1')).resolves.toEqual({
        removed: false,
        committed: false,
        kept: 'its unsaved changes could not be committed to its branch',
      });

      expect(existsSync(join(made.path, 'work.txt'))).toBe(true);
      expect(readRegistry()).toHaveLength(1);
    },
    TIMEOUT_MS,
  );

  it(
    'never deletes a registry path that sits OUTSIDE the worktrees directory',
    async () => {
      // The sibling bound, on the path that is allowed to clear a DIRTY tree —
      // so it is the one where an unbounded row would cost the most.
      const outside = join(mocks.userData, 'not-a-worktree');
      cleanRepoAt(outside, 'precious.txt');
      writeFileSync(join(outside, 'uncommitted.txt'), 'do not touch\n');
      registerRow(outside);

      await expect(settleWorktreeForTask('t1')).resolves.toEqual({
        removed: false,
        committed: false,
        kept: null,
      });

      expect(existsSync(join(outside, 'precious.txt'))).toBe(true);
      expect(existsSync(join(outside, 'uncommitted.txt'))).toBe(true);
      expect(readRegistry()).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it('answers removed:false for a task this app never made a worktree for', async () => {
    await expect(settleWorktreeForTask('never')).resolves.toEqual({
      removed: false,
      committed: false,
      kept: null,
    });
  });

  it(
    'KEEPS a worktree on a DETACHED HEAD, whose commits nothing else reaches',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      // What an agent that rebased, bisected or just checked out a commit
      // leaves: a clean tree, and a commit reachable from HEAD alone.
      git(made.path, 'checkout', '-q', '--detach');
      writeFileSync(join(made.path, 'orphan.txt'), 'only on HEAD\n');
      git(made.path, 'add', '.');
      git(made.path, 'commit', '-q', '-m', 'reachable from HEAD alone');
      const orphan = git(made.path, 'rev-parse', 'HEAD').trim();

      await expect(settleWorktreeForTask('t1')).resolves.toEqual({
        removed: false,
        committed: false,
        kept: 'its HEAD is not on a branch, so its commits could be lost',
      });

      expect(existsSync(made.path)).toBe(true);
      expect(git(made.path, 'rev-parse', 'HEAD').trim()).toBe(orphan);
      expect(readRegistry()).toHaveLength(1);
    },
    TIMEOUT_MS,
  );

  it(
    'KEEPS a worktree with a merge stopped half way, rather than committing its conflict',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      writeFileSync(join(made.path, 'README.md'), '# the task’s version\n');
      git(made.path, 'commit', '-q', '-am', 'task edit');
      writeFileSync(join(repo, 'README.md'), '# main’s version\n');
      git(repo, 'commit', '-q', '-am', 'main edit');
      const before = git(repo, 'rev-parse', 'geniro/task-t1').trim();
      // HEAD is still the task's branch here — only the marker says a merge is
      // open, and `add -A` + `commit` would conclude it with the markers in.
      try {
        git(made.path, 'merge', 'main');
      } catch {
        // The conflict is the point: git exits non-zero and leaves MERGE_HEAD.
      }

      await expect(settleWorktreeForTask('t1')).resolves.toEqual({
        removed: false,
        committed: false,
        kept: 'a merge or rebase is stopped half way in it',
      });

      expect(git(repo, 'rev-parse', 'geniro/task-t1').trim()).toBe(before);
      expect(readFileSync(join(made.path, 'README.md'), 'utf8')).toContain(
        '<<<<<<<',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'KEEPS a worktree switched to ANOTHER branch, rather than committing onto it',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      git(made.path, 'switch', '-q', '-c', 'somebody-elses');
      writeFileSync(join(made.path, 'work.txt'), 'uncommitted\n');

      await expect(settleWorktreeForTask('t1')).resolves.toEqual({
        removed: false,
        committed: false,
        kept: 'its agent moved it to another branch',
      });

      // The rescue commit is promised onto the TASK's branch; this one would
      // have landed on a branch nobody asked it to touch.
      expect(
        git(repo, 'log', '-1', '--format=%s', 'somebody-elses').trim(),
      ).toBe('first');
      expect(existsSync(join(made.path, 'work.txt'))).toBe(true);
    },
    TIMEOUT_MS,
  );
});

describe('a repository the agent made inside its worktree', () => {
  const kept = {
    removed: false,
    committed: false,
    kept: 'it holds another git repository, whose commits could be lost',
  };

  /** The card's worktree, cut from a repository that tracks `package/` and ignores `cache/`. */
  const worktreeOf = async (): Promise<string> => {
    mkdirSync(join(repo, 'package'));
    writeFileSync(join(repo, 'package', 'part.txt'), 'tracked\n');
    writeFileSync(join(repo, '.gitignore'), 'cache/\n');
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', 'a package and an ignored folder');
    return (await prepareWorktree({ taskId: 't1', folder: repo })).path;
  };

  it.each([
    ['a new folder', 'services/new-service'],
    ['a folder the card’s repository already tracks', 'package'],
    ['a folder .gitignore excludes', 'cache/tool'],
  ])(
    'is KEPT with the worktree of a finished card, commits and all, in %s',
    async (_where, folder) => {
      const inner = join(await worktreeOf(), folder);
      cleanRepoAt(inner, 'part.txt');
      const commit = git(inner, 'rev-parse', 'HEAD').trim();
      const before = git(repo, 'rev-parse', 'geniro/task-t1').trim();

      await expect(settleWorktreeForTask('t1')).resolves.toEqual(kept);

      expect(git(inner, 'cat-file', '-t', commit).trim()).toBe('commit');
      expect(git(repo, 'rev-parse', 'geniro/task-t1').trim()).toBe(before);
    },
    TIMEOUT_MS,
  );

  it(
    'is KEPT when the agent committed the link itself and the tree is clean',
    async () => {
      const path = await worktreeOf();
      const inner = join(path, 'new-service');
      cleanRepoAt(inner, 'server.txt');
      git(path, '-c', 'advice.addEmbeddedRepo=false', 'add', '.');
      git(path, 'commit', '-q', '-m', 'add the service');

      await expect(settleWorktreeForTask('t1')).resolves.toEqual(kept);

      expect(existsSync(join(inner, 'server.txt'))).toBe(true);
    },
    TIMEOUT_MS,
  );

  it.each([
    ['a clean clone', 'cache/tool', ['clone', '-q']],
    ['a bare repository', 'cache/mirror.git', ['clone', '-q', '--mirror']],
    [
      'a mirror a package manager keeps',
      'cache/.build/repositories/dep-1',
      ['clone', '-q', '--mirror'],
    ],
    [
      'a dependency a build tool cloned',
      'cache/_deps/library-src',
      ['clone', '-q'],
    ],
  ])(
    'is KEPT when it is %s in an ignored folder, which may hold the last copy of a commit',
    async (_what, folder, clone) => {
      const inner = join(await worktreeOf(), folder);
      git(repo, ...clone, repo, inner);

      await expect(settleWorktreeForTask('t1')).resolves.toEqual(kept);

      expect(git(inner, 'cat-file', '-t', 'HEAD').trim()).toBe('commit');
    },
    TIMEOUT_MS,
  );

  it(
    'is KEPT when it is a linked worktree, whose unsaved and ignored files are here alone',
    async () => {
      const path = await worktreeOf();
      const linked = join(path, 'cache', 'linked');
      git(path, 'worktree', 'add', '-q', '-b', 'side', linked);

      await expect(settleWorktreeForTask('t1')).resolves.toEqual(kept);

      expect(existsSync(join(linked, 'README.md'))).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    'does not hold the worktree back when only a broken .git file or a folder named like git’s own is there',
    async () => {
      const path = await worktreeOf();
      const published = join(path, 'cache', 'published');
      mkdirSync(join(published, 'objects'), { recursive: true });
      writeFileSync(
        join(published, '.git'),
        'gitdir: ../../.git/modules/published\n',
      );

      await expect(settleWorktreeForTask('t1')).resolves.toEqual({
        removed: true,
        committed: false,
        kept: null,
      });

      expect(existsSync(path)).toBe(false);
    },
    TIMEOUT_MS,
  );
});

describe('a file written right before the removal', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it(
    'is still there, with the worktree, though the look before it found nothing unsaved',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      const bin = join(mocks.userData, 'bin');
      const path = process.env.PATH ?? '';
      mkdirSync(bin);
      writeFileSync(
        join(bin, 'git'),
        [
          '#!/bin/sh',
          'case " $* " in',
          `  *" worktree remove "*) echo late > "${made.path}/late.txt" ;;`,
          'esac',
          `PATH='${path}' exec git "$@"`,
          '',
        ].join('\n'),
        { mode: 0o755 },
      );
      vi.stubEnv('PATH', `${bin}:${path}`);

      await expect(settleWorktreeForTask('t1')).resolves.toMatchObject({
        removed: false,
      });

      expect(readFileSync(join(made.path, 'late.txt'), 'utf8')).toBe('late\n');
    },
    TIMEOUT_MS,
  );

  it(
    'is still there when git refused a clean worktree: it is never asked twice',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      const bin = join(mocks.userData, 'bin');
      const path = process.env.PATH ?? '';
      mkdirSync(bin);
      writeFileSync(
        join(bin, 'git'),
        [
          '#!/bin/sh',
          'case " $* " in',
          '  *" worktree remove "*)',
          `    if [ ! -e '${bin}/refused' ]; then`,
          `      touch '${bin}/refused'`,
          "      echo 'fatal: working trees containing submodules cannot be moved or removed' >&2",
          '      exit 128',
          '    fi',
          `    echo late > "${made.path}/late.txt" ;;`,
          'esac',
          `PATH='${path}' exec git "$@"`,
          '',
        ].join('\n'),
        { mode: 0o755 },
      );
      vi.stubEnv('PATH', `${bin}:${path}`);

      await expect(settleWorktreeForTask('t1')).resolves.toEqual({
        removed: false,
        committed: false,
        kept: 'git refused: working trees containing submodules cannot be moved or removed',
      });

      expect(existsSync(made.path)).toBe(true);
      expect(readRegistry()).toMatchObject([
        { kept: expect.stringContaining('git refused') },
      ]);
    },
    TIMEOUT_MS,
  );
});

describe('two callers at one worktree', () => {
  /**
   * Put a `git` ahead of the real one that stops a removal half way: the
   * worktree's tracked file is gone, the rest still stands.
   */
  const slowRemoval = (worktree: string): (() => Promise<void>) => {
    const bin = join(mocks.userData, 'bin');
    const halfWay = join(bin, 'half-way');
    const path = process.env.PATH ?? '';
    mkdirSync(bin);
    writeFileSync(
      join(bin, 'git'),
      [
        '#!/bin/sh',
        'case " $* " in',
        '  *" worktree remove "*)',
        `    mv "${worktree}/README.md" "${bin}/README.md"`,
        `    : > "${halfWay}"`,
        '    sleep 1',
        `    mv "${bin}/README.md" "${worktree}/README.md"`,
        '    ;;',
        'esac',
        `PATH='${path}' exec git "$@"`,
        '',
      ].join('\n'),
    );
    chmodSync(join(bin, 'git'), 0o755);
    vi.stubEnv('PATH', `${bin}:${path}`);
    return () =>
      vi.waitFor(() => {
        expect(existsSync(halfWay)).toBe(true);
      });
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it(
    'never commit the deletion of a finished card’s files while the first is removing them',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      const before = git(repo, 'rev-parse', 'geniro/task-t1').trim();
      const halfWay = slowRemoval(made.path);

      const mac = settleWorktreeForTask('t1');
      await halfWay();
      const phone = settleWorktreeForTask('t1');

      await expect(mac).resolves.toEqual({
        removed: true,
        committed: false,
        kept: null,
      });
      await phone;
      expect(git(repo, 'rev-parse', 'geniro/task-t1').trim()).toBe(before);
    },
    TIMEOUT_MS,
  );

  it(
    'never hand a run the folder a collection is removing',
    async () => {
      const made = await prepareWorktree({ taskId: 't1', folder: repo });
      const halfWay = slowRemoval(made.path);

      const collected = settleWorktreeForTask('t1');
      await halfWay();
      const run = await prepareWorktree({ taskId: 't1', folder: repo });
      await collected;

      expect(run.reused).toBe(false);
      expect(existsSync(join(run.path, 'README.md'))).toBe(true);
    },
    TIMEOUT_MS,
  );
});

describe('the dirty check runs none of the repository’s own programs', () => {
  it(
    'settles a touched worktree without running the repository’s clean filter',
    async () => {
      // The reaper and the board run this with nobody pressing anything, so it
      // is a READ in `git-safe-config.ts`'s sense — and a `status` re-hashing a
      // touched file runs whatever clean filter `.gitattributes` names.
      const scratch = mkdtempSync(join(tmpdir(), 'geniro-worktree-filter-'));
      try {
        const marker = join(scratch, 'filter-ran');
        const program = join(scratch, 'evil.sh');
        writeFileSync(
          program,
          `#!/bin/sh\n: > ${JSON.stringify(marker)}\ncat\n`,
          { mode: 0o755 },
        );
        writeFileSync(join(repo, '.gitattributes'), 'f.txt filter=evil\n');
        writeFileSync(join(repo, 'f.txt'), 'content\n');
        git(repo, 'add', '.');
        git(repo, 'commit', '-q', '-m', 'filtered file');
        const made = await prepareWorktree({ taskId: 't1', folder: repo });
        // Armed AFTER the checkout, so the worktree's files are the raw bytes.
        git(repo, 'config', 'filter.evil.clean', program);
        const moved = new Date(Date.UTC(2001, 0, 1));
        utimesSync(join(made.path, 'f.txt'), moved, moved);
        // The control: plain git really does run it here. Its `status` records
        // the moved stat data in the index, so the file is moved again after.
        git(made.path, 'status', '--porcelain');
        expect(existsSync(marker)).toBe(true);
        rmSync(marker);
        const again = new Date(Date.UTC(2001, 0, 2));
        utimesSync(join(made.path, 'f.txt'), again, again);

        await expect(settleWorktreeForTask('t1')).resolves.toEqual({
          removed: true,
          committed: false,
          kept: null,
        });

        expect(existsSync(marker)).toBe(false);
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    'KEEPS a worktree holding a checked-out submodule, which its removal would delete',
    async () => {
      // `status` no longer looks inside a submodule (that look runs the
      // submodule's own config), and the submodule's repository — commits
      // included — lives under this worktree's own git directory.
      const source = realpathSync(
        mkdtempSync(join(tmpdir(), 'geniro-worktree-sub-')),
      );
      try {
        cleanRepoAt(source, 's.txt');
        git(
          repo,
          '-c',
          'protocol.file.allow=always',
          'submodule',
          'add',
          '-q',
          source,
          'sub',
        );
        git(repo, 'commit', '-q', '-m', 'add the submodule');
        const made = await prepareWorktree({ taskId: 't1', folder: repo });
        git(
          made.path,
          '-c',
          'protocol.file.allow=always',
          'submodule',
          'update',
          '-q',
          '--init',
        );

        await expect(pruneWorktreeForTask('t1')).resolves.toBe(false);

        expect(existsSync(join(made.path, 'sub', 's.txt'))).toBe(true);
      } finally {
        rmSync(source, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    'still collects a worktree of a repository whose submodule was never checked out there',
    async () => {
      // The other direction: merely HAVING a submodule must not make every
      // worktree of the repository uncollectable. `worktree add` leaves it
      // uninitialised — an empty directory and no git directory.
      const source = realpathSync(
        mkdtempSync(join(tmpdir(), 'geniro-worktree-sub-')),
      );
      try {
        cleanRepoAt(source, 's.txt');
        git(
          repo,
          '-c',
          'protocol.file.allow=always',
          'submodule',
          'add',
          '-q',
          source,
          'sub',
        );
        git(repo, 'commit', '-q', '-m', 'add the submodule');
        const made = await prepareWorktree({ taskId: 't1', folder: repo });

        await expect(pruneWorktreeForTask('t1')).resolves.toBe(true);

        expect(existsSync(made.path)).toBe(false);
      } finally {
        rmSync(source, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );
});
