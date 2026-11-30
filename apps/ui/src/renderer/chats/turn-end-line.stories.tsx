import type { Meta, StoryObj } from '@storybook/react-vite';

import { TurnEndLine } from './turn-end-line';

const meta = {
  title: 'Chats/TurnEndLine',
  component: TurnEndLine,
  args: { tone: 'done', children: 'Done · 21s · $0.42' },
  decorators: [
    (story) => <div className="w-[720px] bg-background p-5">{story()}</div>,
  ],
} satisfies Meta<typeof TurnEndLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Done: Story = {};

export const Stopped: Story = {
  args: { tone: 'stopped', children: 'Stopped · 1m 04s · $0.18' },
};

export const Failed: Story = {
  args: { tone: 'failed', children: 'Failed' },
};
