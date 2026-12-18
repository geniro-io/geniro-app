import type { Meta, StoryObj } from '@storybook/react-vite';

import { NewMessagesDivider } from './new-messages-divider';
import { OlderMessagesControl } from './older-messages-control';
import { TranscriptDivider } from './transcript-divider';

const meta = {
  title: 'Chats/TranscriptDivider',
  component: TranscriptDivider,
  args: { children: 'Yesterday' },
  decorators: [
    (story) => (
      <div className="flex w-[720px] flex-col gap-4 bg-background p-5">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof TranscriptDivider>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DateDivider: Story = {};

export const Compacted: Story = {
  args: { children: 'Conversation compacted · 412k → 38k' },
};

export const ModelChanged: Story = {
  args: { children: 'Model changed to fable' },
};

export const LoadOlder: Story = {
  render: () => (
    <OlderMessagesControl
      loading={false}
      onLoad={() => {}}
      slot="story-older"
    />
  ),
};

export const LoadingConversation: Story = {
  render: () => <TranscriptDivider>Loading conversation…</TranscriptDivider>,
};

export const NewMessages: Story = {
  render: () => <NewMessagesDivider />,
};
