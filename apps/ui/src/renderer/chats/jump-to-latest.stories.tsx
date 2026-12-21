import type { Meta, StoryObj } from '@storybook/react-vite';

import { JumpToLatest } from './jump-to-latest';

const meta = {
  title: 'Chats/JumpToLatest',
  component: JumpToLatest,
  args: { visible: true, count: 3, onJump: () => {} },
  decorators: [
    (story) => (
      <div className="relative h-[80px] w-[720px] bg-background">{story()}</div>
    ),
  ],
} satisfies Meta<typeof JumpToLatest>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithNewMessages: Story = {};

export const WithoutCount: Story = {
  args: { count: 0 },
};

export const LoadingNewest: Story = {
  args: { catchUp: { runId: 'r1', phase: 'loading' } },
};

export const LoadingNewestAtTail: Story = {
  args: { visible: false, catchUp: { runId: 'r1', phase: 'loading' } },
};

export const NewestFailed: Story = {
  args: { catchUp: { runId: 'r1', phase: 'failed' }, onRetry: () => {} },
};

export const Offline: Story = {
  args: {
    visible: false,
    catchUp: { runId: 'r1', phase: 'offline' },
    onRetry: () => {},
  },
};
