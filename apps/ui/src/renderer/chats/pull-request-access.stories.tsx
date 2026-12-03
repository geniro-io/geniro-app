import type { Meta, StoryObj } from '@storybook/react-vite';

import { PullRequestAccessNote } from './pull-request-access';

const meta = {
  title: 'Chats/PullRequestAccessNote',
  component: PullRequestAccessNote,
  decorators: [
    (story) => (
      <div className="w-[320px] rounded-xl bg-popover p-1.5 shadow-panel-lg">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof PullRequestAccessNote>;

export default meta;
type Story = StoryObj<typeof meta>;

export const GlabMissing: Story = {
  args: {
    access: {
      reason: 'cli-missing',
      cli: 'glab',
      host: 'gitlab.com',
      command: ['brew', 'install', 'glab'],
    },
  },
};

export const GlabSignedOut: Story = {
  args: {
    access: {
      reason: 'signed-out',
      cli: 'glab',
      host: 'gitlab.example.com',
      command: ['glab', 'auth', 'login', '--hostname', 'gitlab.example.com'],
    },
  },
};

export const NoAccess: Story = {
  args: {
    access: {
      reason: 'no-access',
      cli: 'glab',
      host: 'gitlab.com',
      path: 'group/project',
      command: null,
    },
  },
};

export const GhMissing: Story = {
  args: {
    access: {
      reason: 'cli-missing',
      cli: 'gh',
      host: 'github.com',
      command: ['brew', 'install', 'gh'],
    },
  },
};
