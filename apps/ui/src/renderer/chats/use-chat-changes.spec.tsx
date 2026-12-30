// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  ChangesPullRequest,
  GitChange,
  GitChanges,
  PullRequestRefResult,
  ThreadChangesRequest,
  ThreadFolderChanges,
} from '../../shared/contracts';
import { mountRoots } from '../__tests__/mount-into-document';
import { useChangesReading } from './use-changes-reading';
import { type ChangesReading } from './use-changes-source';
import { type ChatChanges, useChatChanges } from './use-chat-changes';

const RUN = 'run-1';
const OWN = '/repo';
const WORKTREE = '/repo/.claude/worktrees/card-padding';
const START = 'f3c7ca6ae198cadd2dab94b76591b67a2184d844';

const change = (path: string, added: number, removed: number): GitChange => ({
  path,
  status: 'modified',
  oldPath: null,
  added,
  removed,
  hash: `${path}:${added}:${removed}`,
});

const holding = (
  changes: GitChange[],
  over: Partial<GitChanges> = {},
): GitChanges => ({
  changes,
  truncated: false,
  unavailableReason: null,
  movedOffStart: false,
  upstreamBase: null,
  baseSha: START,
  pullRequest: null,
  ...over,
});

const UNANSWERED = holding([], {
  unavailableReason: 'git could not read this folder’s changes.',
  failed: true,
});

type Disk = [folder: string, result: GitChanges][];

const answerOf = (disk: Disk): ThreadFolderChanges[] =>
  disk.map(([folder, result]) => ({ folder, result }));

afterEach(() => {
  vi.unstubAllGlobals();
});

const openRoot = mountRoots();

interface Shown {
  changes: ChatChanges;
  reading: ChangesReading | null;
}

interface Asked {
  runId?: string;
  pullRequests?: readonly ChangesPullRequest[];
  byKey?: ReadonlyMap<string, PullRequestRefResult>;
}

const NO_ROWS = new Map<string, PullRequestRefResult>();
const ROW = {
  owner: 'acme',
  repo: 'web',
  number: 7,
  url: 'https://github.com/acme/web/pull/7',
  seq: 1,
  opened: true,
};
const ROWS = [ROW];

function open(getThreadChanges: unknown): {
  now: () => Shown;
  show: (asked?: Asked) => Promise<void>;
  unmount: () => void;
} {
  vi.stubGlobal('geniro', { getThreadChanges });
  let latest: Shown | null = null;
  function Probe({ runId = RUN, pullRequests, byKey }: Asked): null {
    const changes = useChatChanges(runId, OWN, START, pullRequests);
    const { reading } = useChangesReading({
      runId,
      hasFolder: true,
      changes,
      pullRequests: byKey === undefined ? undefined : ROWS,
      byKey: byKey ?? NO_ROWS,
    });
    latest = { changes, reading };
    return null;
  }
  const { root } = openRoot();
  return {
    now: () => latest!,
    show: (asked = {}) =>
      act(async () => {
        root.render(<Probe {...asked} />);
      }),
    unmount: () => act(() => root.unmount()),
  };
}

describe('what a thread’s folders come to', () => {
  it('asks once for the whole thread, and counts a worktree’s files beside the folder’s own', async () => {
    const getThreadChanges = vi.fn(async (_asked: ThreadChangesRequest) =>
      answerOf([
        [OWN, holding([change('DESIGN.md', 1, 1)])],
        [WORKTREE, holding([change('card-padding.ts', 2, 2)])],
      ]),
    );
    const thread = open(getThreadChanges);
    await thread.show();

    expect(getThreadChanges).toHaveBeenCalledExactlyOnceWith({
      runId: RUN,
      pullRequests: [],
    });
    expect(thread.now().reading?.summary).toEqual({
      files: 2,
      added: 3,
      removed: 3,
    });
    expect(
      thread
        .now()
        .changes.folders.map(({ folder, changes }) => [
          folder,
          changes.map(({ path }) => path),
        ]),
    ).toEqual([
      [OWN, ['DESIGN.md']],
      [WORKTREE, ['card-padding.ts']],
    ]);
  });

  it('is approximate while a folder may count an ended pull request’s files again', async () => {
    const thread = open(async () =>
      answerOf([
        [OWN, holding([])],
        [
          WORKTREE,
          holding([change('one.ts', 1, 0)], { mayRepeat: ['fix/one'] }),
        ],
      ]),
    );
    await thread.show();

    expect(thread.now().reading).toMatchObject({
      summary: { files: 1 },
      approximate: true,
    });
  });

  it('counts one change once in two worktrees, and one path changed differently twice', async () => {
    const same = change('case-page.tsx', 10, 4);
    const thread = open(async () =>
      answerOf([
        [OWN, holding([])],
        [WORKTREE, holding([same])],
        ['/repo/wt/copy', holding([same, change('tabs.tsx', 5, 1)])],
        ['/repo/wt/other', holding([change('tabs.tsx', 7, 2)])],
      ]),
    );
    await thread.show();

    expect(thread.now().reading?.summary).toEqual({
      files: 3,
      added: 22,
      removed: 7,
    });
  });

  it.each([
    ['holds no changes', holding([])],
    [
      'is no repository',
      holding([], { unavailableReason: 'Not a git repository.' }),
    ],
  ])('lists no section for a worktree that %s', async (_case, result) => {
    const thread = open(async () =>
      answerOf([
        [OWN, holding([])],
        [WORKTREE, result],
      ]),
    );
    await thread.show();

    expect(thread.now().changes.folders.map(({ folder }) => folder)).toEqual([
      OWN,
    ]);
    expect(thread.now().reading?.summary?.files).toBe(0);
  });

  it('changes nothing on screen when a read says the same, and does not read again for the same pull requests', async () => {
    const getThreadChanges = vi.fn(async () =>
      answerOf([[OWN, holding([change('DESIGN.md', 1, 1)])]]),
    );
    const thread = open(getThreadChanges);
    const list = (): ChangesPullRequest[] => [
      { repository: 'acme/web', headRefName: 'top', baseRefName: 'main' },
    ];
    await thread.show({ pullRequests: list() });
    const before = thread.now().changes.folders;

    await thread.show({ pullRequests: list() });
    expect(getThreadChanges).toHaveBeenCalledOnce();

    await act(() => thread.now().changes.refresh(true));
    expect(getThreadChanges).toHaveBeenCalledTimes(2);
    expect(thread.now().changes.folders).toBe(before);
  });
});

describe('a reading of folders and pull requests together', () => {
  const pullRequest = (state: 'open' | 'merged'): Asked => ({
    pullRequests: [
      {
        repository: 'acme/web',
        headRefName: 'feat/7',
        baseRefName: 'main',
        state,
      },
    ],
    byKey: new Map([
      [
        'acme/web#7',
        {
          ref: ROW,
          pullRequest: {
            number: 7,
            title: 'Seven',
            state,
            headRefName: 'feat/7',
            added: 90,
            removed: 9,
            changedFiles: 9,
          } as PullRequestRefResult['pullRequest'],
        },
      ],
    ]),
  });
  const ofPullRequest = holding([change('seven.ts', 40, 2)], {
    pullRequest: { repository: 'acme/web', headRefName: 'feat/7' },
  });
  const stray = holding([change('stray.ts', 1, 0)]);

  it('keeps the last whole figures through a merge until the folders are read against it, and never mixes the two', async () => {
    let answer: () => Promise<ThreadFolderChanges[]> = async () =>
      answerOf([
        [OWN, stray],
        [WORKTREE, ofPullRequest],
      ]);
    const thread = open(() => answer());
    await thread.show(pullRequest('open'));
    const whole = { files: 2, added: 41, removed: 2 };
    expect(thread.now().reading?.summary).toEqual(whole);

    let release = (_disk: Disk): void => undefined;
    answer = () =>
      new Promise((resolve) => {
        release = (disk) => resolve(answerOf(disk));
      });
    await thread.show(pullRequest('merged'));
    expect(thread.now().reading?.summary).toEqual(whole);

    // git gives no answer about one folder: neither its old files nor the
    // others' new ones are counted against the merged pull request.
    await act(async () =>
      release([
        [OWN, stray],
        [WORKTREE, UNANSWERED],
      ]),
    );
    expect(thread.now().reading).toMatchObject({
      summary: whole,
      merged: null,
      note: 'These are the last figures read. Git gave no answer about card-padding.',
    });
    expect(thread.now().changes.error).toContain('card-padding');

    answer = async () =>
      answerOf([
        [OWN, stray],
        [WORKTREE, holding([])],
      ]);
    await act(() => thread.now().changes.refresh(true));
    expect(thread.now().changes.error).toBeNull();
    expect(thread.now().reading).toMatchObject({
      summary: { files: 1, added: 1, removed: 0 },
      merged: 'Merged · 1',
      note: null,
    });
  });

  it('gives no figures before the first read against the pull requests known now', async () => {
    const releases: (() => void)[] = [];
    const thread = open(
      () =>
        new Promise((resolve) => {
          releases.push(() => resolve(answerOf([[OWN, stray]])));
        }),
    );
    await thread.show();
    expect(thread.now().reading).toBeNull();

    await thread.show(pullRequest('merged'));
    await act(async () => releases[0]!());
    expect(thread.now().reading).toBeNull();

    await act(async () => releases[1]!());
    expect(thread.now().reading?.summary?.files).toBe(1);
  });

  it('says the first figures are a floor while a folder was never answered about', async () => {
    let disk: Disk = [
      [OWN, holding([change('DESIGN.md', 1, 1)])],
      [WORKTREE, UNANSWERED],
    ];
    const thread = open(async () => answerOf(disk));
    await thread.show();
    expect(thread.now().reading).toMatchObject({
      summary: { files: 1 },
      partial: true,
      note: 'Git gave no answer about card-padding.',
    });
    expect(thread.now().changes.unreadFolders).toEqual([WORKTREE]);

    disk = [
      [OWN, holding([change('DESIGN.md', 1, 1)])],
      [WORKTREE, holding([change('card-padding.ts', 2, 2)])],
    ];
    await act(() => thread.now().changes.refresh(true));
    expect(thread.now().reading).toMatchObject({
      summary: { files: 2 },
      partial: false,
      note: null,
    });
    expect(thread.now().changes.unreadFolders).toEqual([]);

    // Again, now that a whole reading stands: it is kept, and the folder is still named.
    disk = [disk[0]!, [WORKTREE, UNANSWERED]];
    await act(() => thread.now().changes.refresh(true));
    expect(thread.now().reading?.summary?.files).toBe(2);
    expect(thread.now().changes.unreadFolders).toEqual([WORKTREE]);
  });

  it('invents no figure when the first read fails, and keeps the last one when a later read does', async () => {
    let fails = true;
    const thread = open(async () => {
      if (fails) {
        throw new Error('the Mac did not answer');
      }
      return answerOf([[OWN, stray]]);
    });
    await thread.show();
    expect(thread.now().reading).toMatchObject({ summary: null });
    expect(thread.now().reading?.note).toContain('the Mac did not answer');

    fails = false;
    await act(() => thread.now().changes.refresh(true));
    expect(thread.now().reading).toMatchObject({
      summary: { files: 1 },
      note: null,
    });

    fails = true;
    await act(() => thread.now().changes.refresh(true));
    expect(thread.now().reading?.summary?.files).toBe(1);
    expect(thread.now().reading?.note).toContain('the last figures read');
    expect(thread.now().changes.unreadFolders).toBeNull();
  });

  it('never shows one thread the figures of another in the same folder', async () => {
    const releases: (() => void)[] = [];
    const thread = open(
      () =>
        new Promise((resolve) => {
          releases.push(() => resolve(answerOf([[OWN, stray]])));
        }),
    );
    await thread.show();
    await act(async () => releases[0]!());
    expect(thread.now().reading?.summary?.files).toBe(1);

    await thread.show({ runId: 'run-2' });
    expect(thread.now().reading).toBeNull();
    expect(thread.now().changes.folders[0]?.changes).toEqual([]);
  });
});

describe('when the changes are read again', () => {
  it('reads once more when the floor ends after a turn that came inside it', async () => {
    vi.useFakeTimers();
    try {
      let disk = [change('a.ts', 1, 0)];
      const getThreadChanges = vi.fn(async () =>
        answerOf([[OWN, holding(disk)]]),
      );
      const thread = open(getThreadChanges);
      await thread.show();
      disk = [change('a.ts', 1, 0), change('b.ts', 40, 2)];

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
        void thread.now().changes.refresh();
        void thread.now().changes.refresh();
      });
      expect(getThreadChanges).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_600_000);
      });
      expect(getThreadChanges).toHaveBeenCalledTimes(2);
      expect(thread.now().reading?.summary?.files).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes no owed read once the panel is gone', async () => {
    vi.useFakeTimers();
    try {
      const getThreadChanges = vi.fn(async () =>
        answerOf([[OWN, holding([])]]),
      );
      const thread = open(getThreadChanges);
      await thread.show();
      act(() => void thread.now().changes.refresh());
      thread.unmount();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(getThreadChanges).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
