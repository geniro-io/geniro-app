import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  checkedOutBranchOf,
  checkoutHeadOf,
  checkoutStateOf,
  mainRepositoryOfWorktree,
} from './repository-root';

// `repositoryRootOf` is pinned through `claudeProjectKey`'s spec, which is its
// first reader and carries the probe it was transcribed from.

let root: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'repository-root-')));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function dir(...segments: string[]): string {
  const path = join(root, ...segments);
  mkdirSync(path, { recursive: true });
  return path;
}

/** A linked worktree of `repo`, laid out as `git worktree add` writes it. */
function worktree(repo: string, name: string): string {
  const tree = dir(name);
  const gitdir = dir(repo.slice(root.length + 1), '.git', 'worktrees', name);
  writeFileSync(join(tree, '.git'), `gitdir: ${gitdir}\n`);
  writeFileSync(join(gitdir, 'commondir'), '../..\n');
  writeFileSync(join(gitdir, 'gitdir'), `${join(tree, '.git')}\n`);
  return tree;
}

/** A checkout of `name` on `branch`; its origin/HEAD names `defaultBranch` when given. */
function checkout(
  name: string,
  branch: string,
  defaultBranch?: string,
): string {
  const path = dir(name);
  writeFileSync(join(dir(name, '.git'), 'HEAD'), `ref: refs/heads/${branch}\n`);
  if (defaultBranch !== undefined) {
    writeFileSync(
      join(dir(name, '.git', 'refs', 'remotes', 'origin'), 'HEAD'),
      `ref: refs/remotes/origin/${defaultBranch}\n`,
    );
  }
  return path;
}

describe('mainRepositoryOfWorktree', () => {
  it('answers the main repository for a worktree, and for a folder inside one', async () => {
    const repo = dir('repo');
    dir('repo', '.git');
    const tree = worktree(repo, 'wt');
    const inside = dir('wt', 'apps', 'ui');

    await expect(mainRepositoryOfWorktree(tree)).resolves.toBe(repo);
    await expect(mainRepositoryOfWorktree(inside)).resolves.toBe(repo);
  });

  it('answers null for an ordinary checkout and its subfolders — they are not re-filed', async () => {
    // A home directory kept under git would otherwise swallow every project.
    dir('repo', '.git');
    const sub = dir('repo', 'packages', 'app');

    await expect(mainRepositoryOfWorktree(dir('repo'))).resolves.toBeNull();
    await expect(mainRepositoryOfWorktree(sub)).resolves.toBeNull();
  });

  it('answers null for a folder in no repository, or one that is gone', async () => {
    await expect(mainRepositoryOfWorktree(dir('plain'))).resolves.toBeNull();
    await expect(
      mainRepositoryOfWorktree(join(root, 'never-created')),
    ).resolves.toBeNull();
  });
});

describe('checkedOutBranchOf', () => {
  it('answers the branch of a checkout, and the same from a folder inside it', async () => {
    const path = checkout('repo', 'feature/login');

    await expect(checkedOutBranchOf(path)).resolves.toBe('feature/login');
    await expect(
      checkedOutBranchOf(dir('repo', 'packages', 'app')),
    ).resolves.toBe('feature/login');
  });

  it('answers null on main or master when no origin/HEAD names a default', async () => {
    await expect(
      checkedOutBranchOf(checkout('main-repo', 'main')),
    ).resolves.toBeNull();
    await expect(
      checkedOutBranchOf(checkout('master-repo', 'master')),
    ).resolves.toBeNull();
  });

  it('answers the branch that origin/HEAD does not name as the default', async () => {
    await expect(
      checkedOutBranchOf(checkout('repo', 'main', 'develop')),
    ).resolves.toBe('main');
    await expect(
      checkedOutBranchOf(checkout('dev', 'develop', 'develop')),
    ).resolves.toBeNull();
  });

  it('answers null for a detached HEAD', async () => {
    const path = dir('repo');
    writeFileSync(
      join(dir('repo', '.git'), 'HEAD'),
      '9fceb02d0ae598e95dc970b74767f19372d61af8\n',
    );

    await expect(checkedOutBranchOf(path)).resolves.toBeNull();
  });

  it('answers the branch of a linked worktree, and of a folder inside it', async () => {
    const repo = dir('repo');
    dir('repo', '.git');
    const tree = worktree(repo, 'wt');
    writeFileSync(
      join(repo, '.git', 'worktrees', 'wt', 'HEAD'),
      'ref: refs/heads/geniro/task-1\n',
    );

    await expect(checkedOutBranchOf(tree)).resolves.toBe('geniro/task-1');
    await expect(checkedOutBranchOf(dir('wt', 'apps', 'ui'))).resolves.toBe(
      'geniro/task-1',
    );
  });

  it('reads origin/HEAD from the repository a linked worktree belongs to', async () => {
    const repo = checkout('repo', 'main', 'develop');
    const tree = worktree(repo, 'wt');
    writeFileSync(
      join(repo, '.git', 'worktrees', 'wt', 'HEAD'),
      'ref: refs/heads/develop\n',
    );

    await expect(checkedOutBranchOf(tree)).resolves.toBeNull();
  });

  it('answers null for a folder in no repository, or one that is gone', async () => {
    await expect(checkedOutBranchOf(dir('plain'))).resolves.toBeNull();
    await expect(
      checkedOutBranchOf(join(root, 'never-created')),
    ).resolves.toBeNull();
  });
});

describe('checkoutStateOf', () => {
  it.each<[string, string | undefined, boolean]>([
    ['feature/login', undefined, false],
    ['main', undefined, true],
    ['develop', undefined, true],
    ['trunk', 'trunk', true],
    ['main', 'develop', true],
  ])(
    'on %s with origin/HEAD at %s, a main branch: %s',
    async (branch, defaultBranch, mainBranch) => {
      const path = checkout('repo', branch, defaultBranch);

      await expect(
        checkoutStateOf(dir('repo', 'packages', 'app')),
      ).resolves.toEqual({
        root: path,
        repository: true,
        cutsWorktrees: true,
        branch,
        mainBranch,
      });
    },
  );

  it('has no branch on a detached HEAD, and is its own root outside a repository', async () => {
    const path = dir('repo');
    writeFileSync(join(dir('repo', '.git'), 'HEAD'), '9fceb02d0ae598e95d\n');
    const plain = dir('plain');

    await expect(checkoutStateOf(path)).resolves.toMatchObject({
      root: path,
      repository: true,
      branch: null,
    });
    await expect(checkoutStateOf(plain)).resolves.toEqual({
      root: plain,
      repository: false,
      cutsWorktrees: false,
      branch: null,
      mainBranch: false,
    });
  });

  it('leaves a missing folder and a bare repository to main, which refuses one and cuts from the other', async () => {
    const bare = dir('bare.git');
    writeFileSync(join(bare, 'HEAD'), 'ref: refs/heads/main\n');
    dir('bare.git', 'refs');
    const objects = dir('bare.git', 'objects');

    for (const folder of [join(bare, 'gone'), bare, objects]) {
      await expect(checkoutStateOf(folder)).resolves.toMatchObject({
        repository: false,
        cutsWorktrees: true,
      });
    }
  });
});

describe('checkoutHeadOf', () => {
  it('reads a checkout, a linked worktree, a detached HEAD and a plain folder as checkoutStateOf does', async () => {
    const repo = checkout('repo', 'feat/card');
    const tree = worktree(repo, 'tree');
    writeFileSync(
      join(repo, '.git', 'worktrees', 'tree', 'HEAD'),
      'ref: refs/heads/feat/own\n',
    );
    const detached = dir('detached');
    writeFileSync(
      join(dir('detached', '.git'), 'HEAD'),
      '9fceb02d0ae598e95d\n',
    );
    const plain = dir('plain');
    const link = join(root, 'link');
    symlinkSync(dir('repo', 'packages'), link);

    for (const folder of [repo, tree, detached, plain, link]) {
      const { root: at, repository, branch } = await checkoutStateOf(folder);
      expect(checkoutHeadOf(folder)).toEqual({ root: at, repository, branch });
    }
    expect(checkoutHeadOf(tree).branch).toBe('feat/own');
    expect(checkoutHeadOf(link)).toMatchObject({ root: repo });
  });

  it('reads a branch holding a line separator, as git accepts it', async () => {
    const repo = checkout('repo', 'qa/line\u2028break');

    expect(checkoutHeadOf(repo).branch).toBe('qa/line\u2028break');
    await expect(checkoutStateOf(repo)).resolves.toMatchObject({
      branch: 'qa/line\u2028break',
    });
  });

  it('is its own root for a folder that is not there', () => {
    const gone = join(root, 'gone');

    expect(checkoutHeadOf(gone)).toEqual({
      root: gone,
      repository: false,
      branch: null,
    });
  });
});
