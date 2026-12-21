import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { CommitterStack } from './pull-request-committers';
import { commitMembersOf } from './run-commit-members';

const MEMBERS = commitMembersOf(
  {
    name: 'Dev Team',
    members: [
      {
        id: 'ceo',
        name: 'Nick Fury · Manager',
        agent: 'claude',
        approval: 'ask',
      },
      {
        id: 'engineer',
        name: 'Tony Stark · Senior Engineer',
        agent: 'claude',
        approval: 'ask',
        avatar: { kind: 'emoji', value: '🛠' },
      },
      {
        id: 'middle',
        name: 'Peter Parker · Middle Engineer',
        agent: 'claude',
        approval: 'ask',
      },
      {
        id: 'qa',
        name: 'Thanos · QA',
        agent: 'cursor-agent',
        approval: 'ask',
        avatar: { kind: 'initials', tone: 'avatar-4' },
      },
    ],
  },
  'dev-team',
);

const meta = {
  title: 'Chats/PullRequestCommitters',
  component: CommitterStack,
  args: { members: MEMBERS.slice(1, 3) },
} satisfies Meta<typeof CommitterStack>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TwoMembers: Story = {};

export const ThreeFaces: Story = { args: { members: MEMBERS.slice(0, 3) } };

/** The fourth member is the +1; the hover text names all four. */
export const FourMembers: Story = { args: { members: MEMBERS } };

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="block">
      <div className="flex flex-col gap-3">
        <CommitterStack members={MEMBERS.slice(1, 3)} />
        <CommitterStack members={MEMBERS} />
      </div>
    </ThemePair>
  ),
};
