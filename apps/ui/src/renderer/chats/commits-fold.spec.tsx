// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { commitAddress } from '../../shared/commit-identity';
import type {
  CommitEntry,
  CommitList,
  PullRequestCommits,
  PullRequestRef,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { pressElement as press } from '../__tests__/clicks';
import { mountRoots } from '../__tests__/mount-into-document';
import type { DaemonApis } from '../daemon-api';
import { RemoteChannelDeniedError } from '../remote/install-remote-bridge';
import { AgentsApiContext } from './agents-api-context';
import { CommitsFold } from './commits-fold';
import {
  commitMembersOf,
  type RunCommitMembers,
  RunCommitMembersContext,
} from './run-commit-members';
import type { CommitSource } from './use-commit-list';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const FOLDER = '/work/shop';
const BASE = 'b'.repeat(40);
const TEMPLATE = 'agents.geniro.io';

const TEAM = {
  name: 'Dev Team',
  members: [
    {
      id: 'engineer',
      name: 'Tony Stark · Senior Engineer',
      agent: 'claude' as const,
      model: 'Opus 5.5',
      approval: 'ask' as const,
      avatar: { kind: 'emoji' as const, value: '🛠' },
    },
    {
      id: 'middle',
      name: 'Peter Parker · Middle Engineer',
      agent: 'claude' as const,
      model: 'Sonnet 5.5',
      approval: 'ask' as const,
    },
  ],
};

const CONTEXT: RunCommitMembers = {
  members: commitMembersOf(TEAM, 'dev-team'),
  addressTemplates: [`{member}.{team}@${TEMPLATE}`],
};

function addressOf(memberId: string): string {
  return commitAddress(
    CONTEXT.addressTemplates[0]!,
    CONTEXT.members.find((member) => member.memberId === memberId)!,
  );
}

function commit(
  over: Partial<CommitEntry> & Pick<CommitEntry, 'sha'>,
): CommitEntry {
  return {
    authorName: 'Sergey Razumovsky',
    authorEmail: 'user@example.com',
    committedAt: '2026-12-21T10:00:00.000Z',
    subject: 'feat(ui): add the commits fold',
    coAuthors: [],
    agentLine: null,
    signature: 'none',
    ...over,
  };
}

const BY_ENGINEER = commit({
  sha: '1'.repeat(40),
  coAuthors: [
    {
      name: 'Tony Stark · Senior Engineer (Dev Team)',
      address: addressOf('engineer'),
    },
  ],
  signature: 'good',
});
const BY_MIDDLE = commit({
  sha: '2'.repeat(40),
  authorName: 'Peter Parker · Middle Engineer (Dev Team)',
  authorEmail: addressOf('middle'),
  committedAt: '2026-12-21T11:30:00.000Z',
  subject: 'fix(ui): keep the filter',
});
const BY_SOMEONE = commit({
  sha: '3'.repeat(40),
  authorName: 'Ada Lovelace',
  authorEmail: 'ada@example.com',
  committedAt: '2026-12-14T10:00:00.000Z',
  subject: 'docs: explain the screen',
  coAuthors: [{ name: 'Claude Opus 5.5', address: 'noreply@anthropic.com' }],
  signature: 'unknown',
});

const FOLDER_SOURCE: CommitSource = {
  kind: 'folder',
  runId: 'run-1',
  folder: FOLDER,
  baseSha: BASE,
};
const PULL_REQUEST: PullRequestRef = {
  owner: 'acme',
  repo: 'shop',
  number: 7,
  url: 'https://github.com/acme/shop/pull/7',
};

function list(
  commits: CommitEntry[],
  over: Partial<CommitList> = {},
): CommitList {
  return { commits, truncated: false, unavailableReason: null, ...over };
}

const listCommits =
  vi.fn<(dir: string, baseSha: string) => Promise<CommitList>>();
const getPullRequestCommits =
  vi.fn<(refs: readonly PullRequestRef[]) => Promise<PullRequestCommits[]>>();

const openRoot = mountRoots();
let root: Root;

let agentsApi: DaemonApis['agents'] | null = null;

afterEach(() => {
  agentsApi = null;
});

async function mount(
  props: Partial<Parameters<typeof CommitsFold>[0]> = {},
  context: RunCommitMembers | null = CONTEXT,
): Promise<void> {
  ({ root } = openRoot());
  await render(props, context);
}

async function render(
  props: Partial<Parameters<typeof CommitsFold>[0]>,
  context: RunCommitMembers | null,
): Promise<void> {
  await act(async () => {
    root.render(
      <AgentsApiContext.Provider value={agentsApi}>
        <RunCommitMembersContext.Provider value={context}>
          <CommitsFold source={FOLDER_SOURCE} {...props} />
        </RunCommitMembersContext.Provider>
      </AgentsApiContext.Provider>,
    );
  });
}

function toggle(): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(
    '[data-slot="commits-fold"] > button',
  )!;
}

async function open(): Promise<void> {
  await press(toggle());
}

function rows(): HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>('[data-slot="commit-row"]'),
  ];
}

function part(row: HTMLElement, name: string): HTMLElement {
  return row.querySelector<HTMLElement>(`[data-commit-part="${name}"]`)!;
}

function chip(label: string): HTMLButtonElement {
  return [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[data-slot="quick-filters"] button',
    ),
  ].find((button) => button.title === label)!;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  listCommits.mockReset();
  listCommits.mockResolvedValue(list([BY_ENGINEER, BY_MIDDLE, BY_SOMEONE]));
  getPullRequestCommits.mockReset();
  window.geniro = createPreloadStub({ listCommits, getPullRequestCommits });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('CommitsFold — a folder', () => {
  it('reads the folder past its base, states the count and stays closed until pressed', async () => {
    await mount();

    expect(listCommits).toHaveBeenCalledExactlyOnceWith(FOLDER, BASE, 'run-1');
    expect(toggle().textContent).toBe('Commits (3)');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(rows()).toHaveLength(0);

    await open();

    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(rows()).toHaveLength(3);
  });

  it("draws a member's commit with its face, name, CLI and model, short id, subject, time and Signed mark", async () => {
    await mount();
    await open();

    const [row] = rows();
    expect(row!.dataset.member).toBe('engineer');
    expect(
      row!
        .querySelector('[data-slot="avatar"]')
        ?.getAttribute('data-avatar-kind'),
    ).toBe('emoji');
    expect(part(row!, 'label').textContent).toBe(
      'Tony Stark · Senior Engineer · claude · Opus 5.5',
    );
    expect(part(row!, 'subject').textContent).toBe(BY_ENGINEER.subject);
    expect(row!.querySelector('[data-slot="commit-sha"]')?.textContent).toBe(
      '1111111',
    );
    expect(row!.querySelector('time')?.textContent).toBe('2h ago');
    expect(
      row!.querySelector('[data-slot="commit-signature"]')?.textContent,
    ).toBe('Signed');
  });

  it('marks a bad signature as such', async () => {
    listCommits.mockResolvedValue(list([{ ...BY_ENGINEER, signature: 'bad' }]));
    await mount();
    await open();

    expect(
      rows()[0]!.querySelector('[data-slot="commit-signature"]')?.textContent,
    ).toBe('Bad signature');
  });
});

describe('CommitsFold — the member filter', () => {
  it('offers Everyone and the members present with their counts, and narrows the rows to one', async () => {
    await mount();
    await open();

    expect(
      [...document.querySelectorAll('[data-slot="quick-filters"] button')].map(
        (button) => button.textContent,
      ),
    ).toEqual([
      'Everyone3',
      'Tony Stark · Senior Engineer1',
      'Peter Parker · Middle Engineer1',
    ]);
    expect(chip('Everyone').getAttribute('aria-pressed')).toBe('true');

    await press(chip('Peter Parker · Middle Engineer'));

    expect(rows().map((row) => row.dataset.member)).toEqual(['middle']);
    expect(
      chip('Peter Parker · Middle Engineer').getAttribute('aria-pressed'),
    ).toBe('true');

    await press(chip('Everyone'));

    expect(rows()).toHaveLength(3);
  });

  it('draws no filter when the commits have one author only', async () => {
    listCommits.mockResolvedValue(list([BY_ENGINEER]));
    await mount();
    await open();

    expect(document.querySelector('[data-slot="quick-filters"]')).toBeNull();
  });

  it('falls back to Everyone when the member it narrowed to no longer has a commit after a re-read', async () => {
    await mount();
    await open();
    await press(chip('Peter Parker · Middle Engineer'));
    listCommits.mockResolvedValue(list([BY_ENGINEER, BY_SOMEONE]));

    await render({ reloadKey: 1 }, CONTEXT);

    expect(rows()).toHaveLength(2);
    expect(chip('Everyone').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('CommitsFold — states', () => {
  it('says a folder the chat no longer holds is not read on a paired device', async () => {
    listCommits.mockRejectedValue(
      new RemoteChannelDeniedError({
        code: 'REMOTE_CHANNEL_DENIED',
        channel: 'geniro:listCommits',
        reason: 'no',
      }),
    );
    await mount();
    await open();

    expect(document.body.textContent).toContain(
      'This folder is no longer one of the chat’s.',
    );
  });

  it('says why the commits could not be read and reads again on Retry', async () => {
    listCommits.mockResolvedValueOnce(
      list([], { unavailableReason: 'git could not read this folder.' }),
    );
    await mount();
    await open();

    const alert = document.querySelector('[data-slot="load-failed"]')!;
    expect(alert.textContent).toContain('Couldn’t load commits.');
    expect(alert.textContent).toContain('git could not read this folder.');
    expect(toggle().textContent).toBe('Commits');

    await press(
      [...alert.querySelectorAll('button')].find(
        (button) => button.textContent === 'Retry',
      )!,
    );

    expect(listCommits).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[data-slot="load-failed"]')).toBeNull();
    expect(rows()).toHaveLength(3);
  });

  it('says a cut list is not the whole of it, and of how many when the host says', async () => {
    listCommits.mockResolvedValue(
      list([BY_ENGINEER, BY_SOMEONE], { truncated: true }),
    );
    await mount();

    expect(toggle().textContent).toBe('Commits (2+)');
    await open();
    const note = () =>
      document.querySelector('[data-slot="commits-truncated"]')?.textContent;
    expect(note()).toBe('Showing the newest 2 commits.');

    getPullRequestCommits.mockResolvedValue([
      {
        ref: PULL_REQUEST,
        ...list([BY_ENGINEER], { truncated: true, total: 487 }),
      },
    ]);
    await render(
      { source: { kind: 'pull-request', ref: PULL_REQUEST } },
      CONTEXT,
    );

    expect(note()).toBe('Showing the newest 1 of 487 commits.');
  });

  it('keeps the rows drawn through a re-read that fails, and says so', async () => {
    await mount();
    await open();
    listCommits.mockResolvedValue(
      list([], { unavailableReason: 'git is busy.' }),
    );

    await render({ reloadKey: 1 }, CONTEXT);

    expect(rows()).toHaveLength(3);
    expect(
      document.querySelector('[data-slot="load-failed"]')?.textContent,
    ).toContain('git is busy.');
  });
});

describe('CommitsFold — a hosted pull request', () => {
  const asked = (commits: CommitEntry[]): PullRequestCommits[] => [
    { ref: PULL_REQUEST, ...list(commits) },
  ];

  it('asks the host only once the fold is opened', async () => {
    getPullRequestCommits.mockResolvedValue(asked([BY_ENGINEER, BY_MIDDLE]));
    await mount({
      source: { kind: 'pull-request', ref: PULL_REQUEST },
      lazy: true,
    });

    expect(getPullRequestCommits).not.toHaveBeenCalled();
    expect(toggle().textContent).toBe('Commits');

    await open();

    expect(getPullRequestCommits).toHaveBeenCalledExactlyOnceWith([
      PULL_REQUEST,
    ]);
    expect(toggle().textContent).toBe('Commits (2)');
    expect(rows().map((row) => row.dataset.member)).toEqual([
      'engineer',
      'middle',
    ]);
  });

  it('says why the host could not list them', async () => {
    getPullRequestCommits.mockResolvedValue([
      {
        ref: PULL_REQUEST,
        ...list([], { unavailableReason: 'gh is not signed in.' }),
      },
    ]);
    await mount({
      source: { kind: 'pull-request', ref: PULL_REQUEST },
      lazy: true,
    });
    await open();

    expect(
      document.querySelector('[data-slot="load-failed"]')?.textContent,
    ).toContain('gh is not signed in.');
  });
});
