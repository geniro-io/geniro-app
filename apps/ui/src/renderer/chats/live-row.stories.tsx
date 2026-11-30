import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThinkingRow } from './live-row';

const THINKING =
  'The retry worker builds a key from the attempt id, so each retry looks like a new charge to the gateway. If the key came from the order instead…';

const meta = {
  title: 'Chats/ThinkingRow',
  component: ThinkingRow,
  args: { since: Date.now() - 8_000, tokens: 250 },
  decorators: [
    (story) => (
      <div className="w-[720px] bg-background p-5">
        <div className="flex w-full flex-col gap-3">{story()}</div>
      </div>
    ),
  ],
} satisfies Meta<typeof ThinkingRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Clock: Story = {};

export const Streaming: Story = {
  args: { text: THINKING },
};
