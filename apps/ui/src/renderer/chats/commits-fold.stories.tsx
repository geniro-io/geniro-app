import type { Meta, StoryObj } from '@storybook/react-vite';

import { commitAddress } from '../../shared/commit-identity';
import type { CommitEntry } from '../../shared/contracts';
import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { CommitsFoldView } from './commits-fold';
import {
  commitMembersOf,
  type RunCommitMembers,
  RunCommitMembersContext,
} from './run-commit-members';
import type { CommitReading } from './use-commit-list';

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
    {
      id: 'qa',
      name: 'Thanos · QA',
      agent: 'cursor-agent' as const,
      approval: 'ask' as const,
      avatar: { kind: 'initials' as const, tone: 'avatar-4' as const },
    },
  ],
};

const TEMPLATE = '{member}.{team}@agents.geniro.invalid';
const MEMBERS = commitMembersOf(TEAM, 'dev-team');
const CONTEXT: RunCommitMembers = {
  members: MEMBERS,
  addressTemplates: [TEMPLATE],
};

const hoursAgo = (hours: number): string =>
  new Date(Date.now() - hours * 3_600_000).toISOString();

function addressOf(index: number): string {
  return commitAddress(TEMPLATE, MEMBERS[index]!);
}

const COMMITS: CommitEntry[] = [
  {
    sha: '9f3c1a27d0e4b5a6c7d8e9f001122334455667788',
    authorName: 'Sergey Razumovsky',
    authorEmail: 'sergey@example.com',
    committedAt: hoursAgo(1),
    subject: 'feat(ui): add the commits fold to the changes screen',
    coAuthors: [
      {
        name: 'Tony Stark · Senior Engineer (Dev Team)',
        address: addressOf(0),
      },
    ],
    agentLine: null,
    signature: 'good',
  },
  {
    sha: '4be0a9917c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7',
    authorName: 'Peter Parker · Middle Engineer (Dev Team)',
    authorEmail: addressOf(1),
    committedAt: hoursAgo(5),
    subject: 'fix(ui): keep the member filter when the list is read again',
    coAuthors: [],
    agentLine: null,
    signature: 'none',
  },
  {
    sha: '17d2c8e45a6b7c8d9e0f1a2b3c4d5e6f708192a3b',
    authorName: 'Sergey Razumovsky',
    authorEmail: 'sergey@example.com',
    committedAt: hoursAgo(30),
    subject: 'docs: explain how a member’s commits are marked',
    coAuthors: [{ name: 'Thanos · QA (Dev Team)', address: addressOf(2) }],
    agentLine: 'cursor-agent · Sonnet 5.5',
    signature: 'unknown',
  },
  {
    sha: 'c0ffee3b9a8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3',
    authorName: 'Ada Lovelace',
    authorEmail: 'ada@example.com',
    committedAt: hoursAgo(24 * 9),
    subject:
      'chore: bump the lockfile after the dependency upgrade that touched every workspace package and its transitive peers',
    coAuthors: [],
    agentLine: null,
    signature: 'bad',
  },
];

function reading(over: Partial<CommitReading> = {}): CommitReading {
  return {
    commits: COMMITS,
    truncated: false,
    error: null,
    loading: false,
    reload: () => undefined,
    ...over,
  };
}

const meta = {
  title: 'Chats/CommitsFold',
  component: CommitsFoldView,
  args: { reading: reading(), context: CONTEXT, defaultOpen: true },
  decorators: [
    (story) => (
      <RunCommitMembersContext.Provider value={CONTEXT}>
        <div className="w-[640px]">{story()}</div>
      </RunCommitMembersContext.Provider>
    ),
  ],
} satisfies Meta<typeof CommitsFoldView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};

export const Closed: Story = { args: { defaultOpen: false } };

export const OfAChat: Story = { args: { context: null } };

export const OneGroupOfCommitsInAWorktree: Story = {
  args: { place: 'cw-1256-padding' },
};

export const Loading: Story = {
  args: { reading: reading({ commits: null, loading: true }) },
};

export const Failed: Story = {
  args: {
    reading: reading({
      commits: null,
      error: 'git could not read this folder.',
    }),
  },
};

export const Empty: Story = {
  args: { reading: reading({ commits: [] }) },
};

export const Truncated: Story = {
  args: { reading: reading({ truncated: true }) },
};

export const RereadFailed: Story = {
  args: { reading: reading({ error: 'git is busy.' }) },
};

/** Both themes at once, and the phone's 358px column. */
export const Sheet: Story = {
  render: () => (
    <RunCommitMembersContext.Provider value={CONTEXT}>
      <ThemePair surface="page">
        <div className="flex flex-col gap-4">
          <div className="w-[560px]">
            <CommitsFoldView
              reading={reading()}
              context={CONTEXT}
              defaultOpen
            />
          </div>
          <PhoneWidth>
            <CommitsFoldView
              reading={reading()}
              context={CONTEXT}
              defaultOpen
            />
          </PhoneWidth>
        </div>
      </ThemePair>
    </RunCommitMembersContext.Provider>
  ),
};
