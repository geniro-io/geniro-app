import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { CallsPauseCard } from './calls-pause-card';

const meta = {
  title: 'Chats/CallsPauseCard',
  component: CallsPauseCard,
  args: {
    calls: 20,
    verdict: null,
    expired: false,
    onRespond: fn(),
  },
  decorators: [
    (story) => (
      <div className="w-[560px] max-w-full bg-background p-4">{story()}</div>
    ),
  ],
} satisfies Meta<typeof CallsPauseCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Pending: Story = {};

export const WentOn: Story = {
  args: { verdict: true, verdictTime: '2026-10-06T12:30:00Z' },
};

export const FinishedWithoutCalls: Story = { args: { verdict: false } };

export const Expired: Story = { args: { expired: true } };
