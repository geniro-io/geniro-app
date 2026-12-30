import { realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChangesPullRequest } from '../shared/contracts';
import {
  addBareOrigin,
  commitFileIn,
  initGitRepo,
  makeRepoDir,
  removeRepoDir,
  runGit,
} from './__tests__/git-changes-repo';
import {
  readChangesSince,
  readLinkedWorktrees,
  readThreadFolders,
} from './git-changes';

vi.setConfig({ testTimeout: 30_000 });

let dir = '';
let trees = '';
let remote = '';
let start = '';

beforeEach(() => {
  dir = makeRepoDir();
  trees = realpathSync(makeRepoDir());
  start = initGitRepo(dir);
  remote = addBareOrigin(dir);
  runGit(dir, ['push', '-q', 'origin', 'main']);
});

afterEach(() => {
  removeRepoDir(dir);
  removeRepoDir(trees);
  rmSync(remote, { recursive: true, force: true });
});

function worktree(name: string, ...from: string[]): string {
  const path = join(trees, name);
  runGit(dir, [
    'worktree',
    'add',
    '-q',
    ...from.slice(0, -1),
    path,
    from.at(-1)!,
  ]);
  return path;
}

function pullRequest(
  headRefName: string,
  headRefOid: string,
  state?: ChangesPullRequest['state'],
): ChangesPullRequest {
  return {
    repository: remote.split('/').slice(-2).join('/'),
    headRefName,
    headRefOid,
    baseRefName: 'main',
    state,
  };
}

/** What each of the thread's folders counts, its own first, as the window reads them. */
async function counted(
  pullRequests: readonly ChangesPullRequest[] = [],
  folders?: readonly string[],
): Promise<Record<string, string[]>> {
  folders ??= [
    dir,
    ...(await readLinkedWorktrees(dir, { createdAfterMs: 0 }))!,
  ];
  const standing = (await readThreadFolders(dir, folders))!;
  const read = await Promise.all(
    folders.map((folder, at) =>
      readChangesSince(folder, start, at > 0, pullRequests, standing),
    ),
  );
  return Object.fromEntries(
    read.map(({ changes }, at) => [
      at === 0 ? 'own' : folders[at]!.split('/').at(-1)!,
      changes.map(({ path }) => path),
    ]),
  );
}

describe('readChangesSince — copies of one branch', () => {
  it('counts a commit in one folder, and in a copy only what it adds', async () => {
    const large = worktree('large', '-b', 'large', start);
    const first = commitFileIn(large, 'one.ts', '1\n', 'one');
    const tip = commitFileIn(large, 'two.ts', '2\n', 'two');
    worktree('review', '--detach', tip);
    worktree('behind', '--detach', first);
    const branched = worktree('branched', '-b', 'branched', first);
    commitFileIn(branched, 'three.ts', '3\n', 'three');
    const edited = worktree('edited', '--detach', tip);
    writeFileSync(join(edited, 'one.ts'), 'edited\n');

    expect(await counted()).toEqual({
      own: [],
      large: ['one.ts', 'two.ts'],
      review: [],
      behind: [],
      branched: ['three.ts'],
      edited: ['one.ts'],
    });
  });

  it('reads an open pull request from the folder with its branch, and a copy of it for nothing', async () => {
    const review = worktree('a-review', '--detach', start);
    const work = worktree('work', '-b', 'feat/one', start);
    const head = commitFileIn(work, 'one.ts', '1\n', 'one');
    runGit(review, ['checkout', '-q', head]);

    expect(await counted([pullRequest('feat/one', head, 'open')])).toEqual({
      own: [],
      'a-review': [],
      work: ['one.ts'],
    });
  });

  it('counts nothing of a merged pull request, only what its folder did since', async () => {
    const work = worktree('work', '-b', 'fix/one', start);
    const head = commitFileIn(work, 'one.ts', '1\n', 'one');
    commitFileIn(dir, 'one.ts', '1\n', 'fix: one, squashed');
    runGit(dir, ['push', '-q', 'origin', 'main']);
    const merged = [pullRequest('fix/one', head, 'merged')];

    expect((await counted(merged)).work).toEqual([]);

    commitFileIn(work, 'after.ts', 'later\n', 'after the merge');
    expect((await counted(merged)).work).toEqual(['after.ts']);

    runGit(work, ['fetch', '-q', 'origin']);
    runGit(work, ['merge', '-q', '-m', 'catch up', 'origin/main']);
    expect((await counted(merged)).work).toEqual(['after.ts']);
  });

  it.each(['merged', 'closed'] as const)(
    'keeps what was pushed to the branch of a %s pull request after it ended',
    async (state) => {
      const work = worktree('work', '-b', 'fix/one', start);
      const head = commitFileIn(work, 'one.ts', '1\n', 'one');
      const ended = [pullRequest('fix/one', head, state)];
      commitFileIn(work, 'after.ts', 'later\n', 'after it ended');
      runGit(work, ['push', '-q', 'origin', 'fix/one']);

      expect((await counted(ended)).work).toEqual(['after.ts']);
    },
  );

  it('counts what is new on a branch whose merged pull request ended at a commit this clone never fetched', async () => {
    commitFileIn(dir, 'one.ts', '1\n', 'fix: one, squashed');
    runGit(dir, ['push', '-q', 'origin', 'main']);
    const work = worktree('work', '-b', 'fix/one', 'main');
    commitFileIn(work, 'after.ts', 'later\n', 'the branch used again');
    runGit(work, ['push', '-q', 'origin', 'fix/one']);

    expect(
      (await counted([pullRequest('fix/one', 'd'.repeat(40), 'merged')])).work,
    ).toEqual(['after.ts']);
  });

  it('names the ended pull requests whose files a folder may count again, and only on the folders that hold their commits', async () => {
    const work = worktree('work', '-b', 'fix/one', start);
    const local = commitFileIn(work, 'one.ts', '1\n', 'one');
    const reviewed = worktree('reviewed', '--detach', local);
    const stacked = worktree('stacked', '-b', 'feat/two', local);
    commitFileIn(stacked, 'two.ts', '2\n', 'two');
    const other = worktree('other', '-b', 'feat/other', start);
    commitFileIn(other, 'other.ts', '3\n', 'other');
    const idle = worktree('idle', '--detach', start);
    const repeats = async (head: string): Promise<unknown[]> =>
      Promise.all(
        [work, reviewed, stacked, other, idle].map(
          async (folder) =>
            (
              await readChangesSince(folder, start, true, [
                pullRequest('fix/one', head, 'merged'),
              ])
            ).mayRepeat,
        ),
      );

    // The host merged a commit of its own on top, which this clone never fetched.
    expect(await repeats('d'.repeat(40))).toEqual([
      ['fix/one'],
      ['fix/one'],
      ['fix/one'],
      undefined,
      undefined,
    ]);
    expect(await repeats(local)).toEqual(Array(5).fill(undefined));

    runGit(work, ['checkout', '-q', '-b', 'renamed']);
    runGit(dir, ['branch', '-D', 'fix/one']);
    expect((await repeats('d'.repeat(40)))[1]).toEqual(['fix/one']);
  });

  it('counts a commit in the copy that is left once the older folder is gone from the disk', async () => {
    const older = worktree('older', '-b', 'work', start);
    const tip = commitFileIn(older, 'one.ts', '1\n', 'one');
    const newer = worktree('newer', '--detach', tip);
    expect(await counted()).toMatchObject({ older: ['one.ts'], newer: [] });

    rmSync(older, { recursive: true, force: true });

    expect((await counted([], [dir, older, newer])).newer).toEqual(['one.ts']);
    expect(await counted()).toEqual({ own: [], newer: ['one.ts'] });
  });

  it('leaves out of a worktree what the thread’s own folder already counts, but not once that folder left the start', async () => {
    const own = commitFileIn(dir, 'own.ts', '1\n', 'own');
    const work = worktree('work', '-b', 'work', own);
    commitFileIn(work, 'more.ts', '2\n', 'more');
    expect(await counted()).toEqual({ own: ['own.ts'], work: ['more.ts'] });

    start = own;
    runGit(dir, ['checkout', '-q', '--detach', `${own}~1`]);
    commitFileIn(dir, 'elsewhere.ts', '3\n', 'elsewhere');
    const copy = worktree('copy', '--detach', 'HEAD');
    commitFileIn(copy, 'copied.ts', '4\n', 'copied');

    expect(await counted()).toMatchObject({
      own: [],
      copy: ['copied.ts', 'elsewhere.ts'],
    });
  });
});
