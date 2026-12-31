import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
}));

import {
  allFinished,
  cleanRepoAt,
  git,
  makeFixtureRepo,
  noneFinished,
  removeFixtureRepo,
  TIMEOUT_MS,
} from './__tests__/worktree-service-repo';
import {
  fireWorktreePath,
  prepareFireWorktree,
  prepareWorktree,
  pruneFireWorktree,
  readFireRegistry,
  readRegistry,
  reapFinishedWorktrees,
  removeWorktreeOnRequest,
  settleFinishedFireWorktree,
  settleFireWorktree,
} from './worktree-service';

let repo: string;

const BRANCH = 'geniro/sched-nightly-20261204-0300';
const fire = (fireId = 'fire-12345678-abcd') => ({
  fireId,
  scheduleId: 's1',
  folder: repo,
  branch: BRANCH,
});

beforeEach(() => {
  const fixture = makeFixtureRepo();
  mocks.userData = fixture.userData;
  repo = fixture.repo;
});

afterEach(() => {
  removeFixtureRepo({ userData: mocks.userData, repo });
});

describe('prepareFireWorktree', () => {
  it(
    'cuts a worktree from the folder HEAD and records it as a fire row',
    async () => {
      const made = await prepareFireWorktree(fire());

      expect(made).toEqual({
        path: fireWorktreePath('fire-12345678-abcd'),
        branch: BRANCH,
        reused: false,
        folder: repo,
      });
      expect(git(made.path, 'rev-parse', 'HEAD')).toBe(
        git(repo, 'rev-parse', 'HEAD'),
      );
      expect(readFireRegistry()).toEqual([
        expect.objectContaining({
          owner: 'schedule-fire',
          fireId: 'fire-12345678-abcd',
          scheduleId: 's1',
          path: made.path,
          branch: BRANCH,
          folder: repo,
        }),
      ]);
      expect(readRegistry()).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    'hands back its own standing worktree as reused, uncommitted work intact',
    async () => {
      const first = await prepareFireWorktree(fire());
      writeFileSync(join(first.path, 'wip.txt'), 'kept\n');

      const again = await prepareFireWorktree(fire());

      expect(again).toEqual({ ...first, reused: true });
      expect(existsSync(join(first.path, 'wip.txt'))).toBe(true);
      expect(readFireRegistry()).toHaveLength(1);
    },
    TIMEOUT_MS,
  );

  it.each([
    [
      'another checkout of the same repository',
      (folder: string) => git(repo, 'worktree', 'add', '-b', 'other', folder),
    ],
    [
      'another repository',
      (folder: string) => cleanRepoAt(folder, 'other.txt'),
    ],
  ])(
    'names the folder its standing worktree was cut from once the project has %s, and gives that worktree back',
    async (_what, make) => {
      const first = await prepareFireWorktree(fire());
      const elsewhere = join(mocks.userData, 'elsewhere');
      make(elsewhere);

      const again = await prepareFireWorktree({ ...fire(), folder: elsewhere });

      expect(again).toEqual({ ...first, reused: true, folder: repo });
      await expect(pruneFireWorktree('fire-12345678-abcd')).resolves.toBe(true);
      expect(existsSync(first.path)).toBe(false);
      expect(readFireRegistry()).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    'appends the fire id to a branch name that is already taken',
    async () => {
      git(repo, 'branch', BRANCH);

      const made = await prepareFireWorktree(fire());

      expect(made.branch).toBe(`${BRANCH}-fire-123`);
      expect(git(made.path, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe(
        `${BRANCH}-fire-123`,
      );
    },
    TIMEOUT_MS,
  );

  it(
    'works in a folder that is no repository directly and records nothing',
    async () => {
      const plain = join(mocks.userData, 'plain');
      mkdirSync(plain);

      const made = await prepareFireWorktree({ ...fire(), folder: plain });

      expect(made).toEqual({
        path: plain,
        branch: null,
        reused: false,
        folder: plain,
      });
      expect(readFireRegistry()).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it('refuses a folder that does not exist', async () => {
    await expect(
      prepareFireWorktree({ ...fire(), folder: join(repo, 'missing') }),
    ).rejects.toThrow(/does not exist/);
  });

  it(
    'refuses a directory in its slot that is not its own worktree',
    async () => {
      const path = fireWorktreePath('fire-12345678-abcd');
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, 'stranger.txt'), 'x');

      await expect(prepareFireWorktree(fire())).rejects.toThrow(
        /not this run's separate copy/,
      );
      expect(existsSync(join(path, 'stranger.txt'))).toBe(true);
    },
    TIMEOUT_MS,
  );
});

describe('fire rows and task rows', () => {
  it(
    'keeps a fire row and a task row apart',
    async () => {
      const task = await prepareWorktree({ taskId: 't1', folder: repo });
      const made = await prepareFireWorktree(fire());

      expect(readRegistry().map((row) => row.path)).toEqual([task.path]);
      expect(readFireRegistry().map((row) => row.path)).toEqual([made.path]);
    },
    TIMEOUT_MS,
  );

  it('ignores a malformed row', () => {
    writeFileSync(
      join(mocks.userData, 'worktrees.json'),
      JSON.stringify([
        {
          owner: 'schedule-fire',
          fireId: 'f1',
          path: 'p',
          branch: 'b',
          folder: 'f',
        },
        { owner: 'somebody', taskId: 't', path: 'p', branch: 'b', folder: 'f' },
        {
          owner: 'schedule-fire',
          scheduleId: 's',
          path: 'p',
          branch: 'b',
          folder: 'f',
        },
      ]),
    );

    expect(readFireRegistry()).toEqual([]);
    expect(readRegistry()).toEqual([]);
  });
});

describe('settleFireWorktree', () => {
  it(
    'commits leftovers, removes the folder and keeps the branch',
    async () => {
      const made = await prepareFireWorktree(fire());
      writeFileSync(join(made.path, 'half-done.txt'), 'not committed\n');

      await expect(settleFireWorktree('fire-12345678-abcd')).resolves.toEqual({
        removed: true,
        committed: true,
        kept: null,
      });

      expect(existsSync(made.path)).toBe(false);
      expect(readFireRegistry()).toEqual([]);
      expect(git(repo, 'show', `${BRANCH}:half-done.txt`)).toBe(
        'not committed\n',
      );
      expect(git(repo, 'log', '-1', '--format=%s', BRANCH).trim()).toBe(
        'chore(geniro): unfinished work from scheduled run fire-12345678-abcd',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'keeps a worktree whose HEAD left its branch',
    async () => {
      const made = await prepareFireWorktree(fire());
      git(made.path, 'checkout', '-q', '--detach');

      await expect(settleFireWorktree('fire-12345678-abcd')).resolves.toEqual({
        removed: false,
        committed: false,
        kept: 'its HEAD is not on a branch, so its commits could be lost',
      });
      expect(existsSync(made.path)).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    'collects nothing when the oracle says the run is not finished or cannot answer',
    async () => {
      const made = await prepareFireWorktree(fire());

      await settleFinishedFireWorktree('fire-12345678-abcd', noneFinished);
      await settleFinishedFireWorktree('fire-12345678-abcd', async () => null);

      expect(existsSync(made.path)).toBe(true);
      await settleFinishedFireWorktree('fire-12345678-abcd', allFinished);
      expect(existsSync(made.path)).toBe(false);
    },
    TIMEOUT_MS,
  );
});

describe('pruneFireWorktree', () => {
  it(
    'removes a clean worktree and refuses a dirty one',
    async () => {
      const made = await prepareFireWorktree(fire());
      writeFileSync(join(made.path, 'wip.txt'), 'x');
      await expect(pruneFireWorktree('fire-12345678-abcd')).resolves.toBe(
        false,
      );
      expect(existsSync(made.path)).toBe(true);

      writeFileSync(join(made.path, 'wip.txt'), 'x');
      git(made.path, 'add', '.');
      git(made.path, 'commit', '-q', '-m', 'saved');
      await expect(pruneFireWorktree('fire-12345678-abcd')).resolves.toBe(true);
      expect(existsSync(made.path)).toBe(false);
    },
    TIMEOUT_MS,
  );
});

describe('reapFinishedWorktrees with fire rows', () => {
  it(
    'asks each oracle only about its own rows and collects what they call finished',
    async () => {
      const task = await prepareWorktree({ taskId: 't1', folder: repo });
      const made = await prepareFireWorktree(fire());
      const askedTasks: string[][] = [];
      const askedFires: string[][] = [];

      const { removed } = await reapFinishedWorktrees({
        task: (ids) => {
          askedTasks.push(ids);
          return noneFinished();
        },
        'schedule-fire': (ids) => {
          askedFires.push(ids);
          return allFinished(ids);
        },
      });

      expect(askedTasks).toEqual([['t1']]);
      expect(askedFires[0]).toEqual(['fire-12345678-abcd']);
      expect(removed).toEqual([made.path]);
      expect(existsSync(task.path)).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    'never removes a fire worktree whose run is live, and never asks the task oracle about one',
    async () => {
      const made = await prepareFireWorktree(fire());
      const askedTasks = vi.fn(allFinished);

      const { removed, kept } = await reapFinishedWorktrees({
        task: askedTasks,
        'schedule-fire': noneFinished,
      });

      expect(askedTasks).not.toHaveBeenCalled();
      expect(removed).toEqual([]);
      expect(kept).toEqual([made.path]);
      expect(existsSync(made.path)).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    'keeps a fire row when there is no fire oracle',
    async () => {
      const made = await prepareFireWorktree(fire());

      const { removed, kept } = await reapFinishedWorktrees({
        task: allFinished,
      });

      expect(removed).toEqual([]);
      expect(kept).toEqual([made.path]);
      expect(readFireRegistry()).toHaveLength(1);
    },
    TIMEOUT_MS,
  );
});

describe('removeWorktreeOnRequest with a fire row', () => {
  it(
    'refuses without a fire oracle and while the run is live',
    async () => {
      const made = await prepareFireWorktree(fire());
      const name = 'sched-fire-12345678-abcd';

      const none = await removeWorktreeOnRequest(name, {
        task: allFinished,
      });
      const live = await removeWorktreeOnRequest(name, {
        task: allFinished,
        'schedule-fire': noneFinished,
      });

      expect(none.removed).toBe(false);
      expect(none.reason).toMatch(/scheduled run/);
      expect(live.removed).toBe(false);
      expect(live.reason).toMatch(/still working/);
      expect(existsSync(made.path)).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    'removes it once the fire oracle says the run is finished',
    async () => {
      const made = await prepareFireWorktree(fire());

      const outcome = await removeWorktreeOnRequest(
        'sched-fire-12345678-abcd',
        { task: noneFinished, 'schedule-fire': allFinished },
      );

      expect(outcome).toEqual({ removed: true, reason: null });
      expect(existsSync(made.path)).toBe(false);
    },
    TIMEOUT_MS,
  );
});
