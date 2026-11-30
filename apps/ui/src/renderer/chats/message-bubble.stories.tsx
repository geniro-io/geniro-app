import type { Meta, StoryObj } from '@storybook/react-vite';

import { MessageBubble } from './message-bubble';

const meta = {
  title: 'Chats/MessageBubble',
  component: MessageBubble,
  args: {
    variant: 'user',
    children: 'Check that refunds are not retried twice.',
  },
  decorators: [
    (story) => (
      <div className="w-[720px] bg-background p-5">
        <div className="flex w-full flex-col gap-3">{story()}</div>
      </div>
    ),
  ],
} satisfies Meta<typeof MessageBubble>;

export default meta;
type Story = StoryObj<typeof meta>;

export const UserMessage: Story = {};

export const UnsentMessage: Story = {
  args: {
    variant: 'unsent',
    children: 'And bump the timeout to 30s.',
  },
};

export const AgentProse: Story = {
  args: {
    variant: 'assistant',
    children:
      'The key now derives from the order id and the attempt group, so a retry reuses it.',
  },
};
