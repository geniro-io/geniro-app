import { rmSync, writeFileSync } from 'node:fs';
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
import { readChangesSince, readLinkedWorktrees } from './git-changes';

vi.setConfig({ testTimeout: 30_000 });

let dir = '';
let trees = '';
let remote = '';
let start = '';

beforeEach(() => {
  dir = makeRepoDir();
  trees = makeRepoDir();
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
): Promise<Record<string, string[]>> {
  const folders = [
    dir,
    ...(await readLinkedWorktrees(dir, { createdAfterMs: 0 })),
  ];
  const read = await Promise.all(
    folders.map((folder, at) =>
      readChangesSince(folder, start, at > 0, pullRequests, folders),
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
