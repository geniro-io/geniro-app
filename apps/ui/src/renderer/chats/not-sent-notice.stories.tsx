import type { Meta, StoryObj } from '@storybook/react-vite';

import { NotSentNotice } from './not-sent-notice';

const meta = {
  title: 'Chats/NotSentNotice',
  component: NotSentNotice,
  args: { reason: null, onResend: () => {} },
  decorators: [
    (story) => (
      <div className="flex w-[720px] justify-end bg-background p-5">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof NotSentNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const StoppedFirst: Story = {};

export const Refused: Story = {
  args: { reason: 'the model is over its context window' },
};

export const WaitingInTheQueue: Story = { args: { again: 'queued' } };

export const SentAgain: Story = { args: { again: 'sent' } };
