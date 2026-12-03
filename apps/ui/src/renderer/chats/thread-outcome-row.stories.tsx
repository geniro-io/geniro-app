import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThreadOutcomeRow } from './thread-outcome-row';

const meta = {
  title: 'Chats/ThreadOutcomeRow',
  component: ThreadOutcomeRow,
  args: {
    author: null,
    time: '15:40',
    outcome: {
      kind: 'success',
      summary: 'the failing spec passes',
      nodeId: 'engineer',
    },
  },
  decorators: [
    (story) => <div className="w-[560px] bg-background p-4">{story()}</div>,
  ],
} satisfies Meta<typeof ThreadOutcomeRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Success: Story = {};

export const Partial: Story = {
  args: {
    author: 'Engineer',
    outcome: {
      kind: 'partial',
      summary: 'the spec passes; the migration is still to do',
      nodeId: 'engineer',
    },
  },
};

export const Failed: Story = {
  args: {
    outcome: {
      kind: 'failed',
      summary: 'the base branch fails the same spec',
      nodeId: 'engineer',
    },
  },
};

export const Abandoned: Story = {
  args: {
    outcome: { kind: 'abandoned', summary: '', nodeId: 'engineer' },
  },
};
