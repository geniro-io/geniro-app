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

export const LongReasonOnAPhone: Story = {
  args: {
    reason:
      'cwd does not exist: /Users/someone/Library/Application Support/Geniro/worktrees/0f9a6d8c-4c5c-4ea9-aef4-9c289ec3a73e',
  },
  decorators: [
    (story) => <div className="flex w-[320px] justify-end">{story()}</div>,
  ],
};

export const WaitingInTheQueue: Story = { args: { again: 'queued' } };

export const SentAgain: Story = { args: { again: 'sent' } };
