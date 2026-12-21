// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { commitAddress } from '../../shared/commit-identity';
import type {
  CommitEntry,
  PullRequestCommits,
  PullRequestInfo,
  PullRequestRef,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountRoots } from '../__tests__/mount-into-document';
import { ThreadPullRequestRow } from './pull-request-row';
import {
  commitMembersOf,
  type RunCommitMembers,
  RunCommitMembersContext,
} from './run-commit-members';
import { forgetPullRequestCommits } from './use-pull-request-committers';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const REF: PullRequestRef = {
  owner: 'acme',
  repo: 'shop',
  number: 7,
  url: 'https://github.com/acme/shop/pull/7',
};

const INFO: PullRequestInfo = {
  number: 7,
  title: 'Pad the total',
  state: 'open',
  isDraft: false,
  headRefName: 'feat/pad',
  isCrossRepository: false,
  headRepositoryOwner: 'acme',
  author: 'someone',
  url: REF.url,
  updatedAt: '2026-12-01T00:00:00Z',
  added: 4,
  removed: 1,
  changedFiles: 2,
};

const NAMES = [
  ['ceo', 'Nick Fury'],
  ['engineer', 'Tony Stark'],
  ['middle', 'Peter Parker'],
  ['qa', 'Thanos'],
  ['researcher', 'Doctor Strange'],
] as const;

const CONTEXT: RunCommitMembers = {
  members: commitMembersOf(
    {
      name: 'Dev Team',
      members: NAMES.map(([id, name]) => ({
        id,
        name,
        agent: 'claude' as const,
        approval: 'ask' as const,
      })),
    },
    'dev-team',
  ),
  addressTemplates: ['{member}.{team}@agents.geniro.invalid'],
};

function byMember(memberId: string, index: number): CommitEntry {
  const member = CONTEXT.members.find((one) => one.memberId === memberId)!;
  return {
    sha: String(index).repeat(40),
    authorName: 'Sergey Razumovsky',
    authorEmail: 'user@example.com',
    committedAt: '2026-12-21T10:00:00.000Z',
    subject: 'feat: a change',
    coAuthors: [
      {
        name: member.memberName,
        address: commitAddress(CONTEXT.addressTemplates[0]!, member),
      },
    ],
    agentLine: null,
    signature: 'none',
  };
}

const BY_SOMEONE_ELSE: CommitEntry = {
  ...byMember('ceo', 9),
  sha: '9'.repeat(40),
  coAuthors: [{ name: 'Claude Opus 5.5', address: 'noreply@anthropic.com' }],
};

const getPullRequestCommits =
  vi.fn<(refs: readonly PullRequestRef[]) => Promise<PullRequestCommits[]>>();

function answer(
  commits: CommitEntry[],
  unavailableReason: string | null = null,
): void {
  getPullRequestCommits.mockResolvedValue([
    { ref: REF, commits, truncated: false, unavailableReason },
  ]);
}

const openRoot = mountRoots();
let root: Root;

async function mount(
  context: RunCommitMembers | null = CONTEXT,
): Promise<void> {
  ({ root } = openRoot());
  await act(async () => {
    root.render(
      <RunCommitMembersContext.Provider value={context}>
        <ThreadPullRequestRow
          result={{ ref: REF, pullRequest: INFO }}
          showRepo={false}
        />
      </RunCommitMembersContext.Provider>,
    );
  });
}

function stack(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '[data-slot="pull-request-committers"] [data-slot="avatar-stack"]',
  );
}

const watches: { notify: (entries: IntersectionObserverEntry[]) => void }[] =
  [];

beforeEach(() => {
  forgetPullRequestCommits();
  getPullRequestCommits.mockReset();
  window.geniro = createPreloadStub({ getPullRequestCommits });
});

afterEach(() => {
  vi.unstubAllGlobals();
  watches.length = 0;
});

describe('ThreadPullRequestRow — who committed', () => {
  it('stacks the faces of up to three members who committed, then +N, and names all of them on one hover', async () => {
    answer(
      ['ceo', 'engineer', 'middle', 'qa'].map((id, index) =>
        byMember(id, index + 1),
      ),
    );
    await mount();

    expect(getPullRequestCommits).toHaveBeenCalledExactlyOnceWith([REF]);
    const faces = stack()!;
    expect(faces.querySelectorAll('[data-slot="avatar"]')).toHaveLength(3);
    expect(
      faces.querySelector('[data-slot="avatar-stack-rest"]')?.textContent,
    ).toBe('+1');
    expect(faces.title).toBe(
      'Commits by Nick Fury, Tony Stark, Peter Parker, Thanos',
    );
    expect(
      [...faces.querySelectorAll('[data-slot="avatar"]')].map((face) =>
        face.getAttribute('title'),
      ),
    ).toEqual(['', '', '']);
  });

  it('draws one face per member however many commits it made, and none for anyone else', async () => {
    answer([
      byMember('engineer', 1),
      byMember('engineer', 2),
      BY_SOMEONE_ELSE,
      byMember('qa', 3),
    ]);
    await mount();

    const faces = stack()!;
    expect(faces.querySelectorAll('[data-slot="avatar"]')).toHaveLength(2);
    expect(faces.querySelector('[data-slot="avatar-stack-rest"]')).toBeNull();
    expect(faces.title).toBe('Commits by Tony Stark, Thanos');
  });

  it('draws nothing, and asks no one, for a chat', async () => {
    answer([byMember('engineer', 1)]);
    await mount(null);

    expect(stack()).toBeNull();
    expect(getPullRequestCommits).not.toHaveBeenCalled();
  });

  it('draws nothing when the host could not list the commits', async () => {
    answer([], 'gh is not signed in.');
    await mount();

    expect(getPullRequestCommits).toHaveBeenCalledTimes(1);
    expect(stack()).toBeNull();
  });

  it('draws nothing when the read throws', async () => {
    getPullRequestCommits.mockRejectedValue(new Error('no link'));
    await mount();

    expect(stack()).toBeNull();
  });

  it('draws nothing while the host has not answered', async () => {
    getPullRequestCommits.mockReturnValue(new Promise(() => {}));
    await mount();

    expect(stack()).toBeNull();
  });

  it('asks the host once for a pull request however many rows name it', async () => {
    answer([byMember('engineer', 1)]);
    await mount();
    await mount();

    expect(getPullRequestCommits).toHaveBeenCalledTimes(1);
    expect(
      document.querySelectorAll('[data-slot="avatar-stack"]'),
    ).toHaveLength(2);
  });

  it('asks again once a held answer is old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      answer([byMember('engineer', 1)]);
      await mount();
      vi.setSystemTime(Date.now() + 3 * 60_000);
      await mount();

      expect(getPullRequestCommits).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ThreadPullRequestRow — only while the row is on screen', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(
          private readonly callback: (
            entries: IntersectionObserverEntry[],
          ) => void,
        ) {
          watches.push({ notify: (entries) => this.callback(entries) });
        }
        observe(): void {}
        disconnect(): void {}
        unobserve(): void {}
      },
    );
  });

  it('watches nothing for a chat, where there is no one to name', async () => {
    await mount(null);

    expect(watches).toHaveLength(0);
  });

  it('asks the host once the row scrolls into view, and not before', async () => {
    answer([byMember('engineer', 1)]);
    await mount();

    expect(getPullRequestCommits).not.toHaveBeenCalled();
    expect(stack()).toBeNull();

    await act(async () => {
      watches[0]!.notify([
        { isIntersecting: false } as IntersectionObserverEntry,
      ]);
    });
    expect(getPullRequestCommits).not.toHaveBeenCalled();

    await act(async () => {
      watches[0]!.notify([
        { isIntersecting: true } as IntersectionObserverEntry,
      ]);
    });

    expect(getPullRequestCommits).toHaveBeenCalledTimes(1);
    expect(stack()).not.toBeNull();
  });
});
