import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { PendingAgentCalls } from './pending-agent-calls';

const meta = {
  title: 'Chats/PendingAgentCalls',
  component: PendingAgentCalls,
  args: {
    items: [],
    onDontStart: fn(() => Promise.resolve()),
    calls: [
      {
        callId: 'call-1',
        launchId: 'launch-1',
        agentId: 'grace',
        name: 'Grace',
        title: 'Review the postcode change',
        waitsFor: null,
        hold: null,
      },
      {
        callId: 'call-2',
        launchId: 'launch-2',
        agentId: null,
        name: 'tax-rules',
        title: 'Check the postcode rules for Germany and Japan',
        waitsFor: '1 background command is still running',
        hold: { kind: 'commands', count: 1 },
      },
    ],
  },
  decorators: [
    (story) => (
      <div className="w-[360px] max-w-full bg-background p-4">{story()}</div>
    ),
  ],
} satisfies Meta<typeof PendingAgentCalls>;

export default meta;
type Story = StoryObj<typeof meta>;

export const StartsAfterTheReply: Story = {};
