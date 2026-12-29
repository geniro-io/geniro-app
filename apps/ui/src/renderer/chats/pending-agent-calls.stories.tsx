import type { Meta, StoryObj } from '@storybook/react-vite';

import { PendingAgentCalls } from './pending-agent-calls';

const meta = {
  title: 'Chats/PendingAgentCalls',
  component: PendingAgentCalls,
  args: {
    items: [],
    calls: [
      {
        callId: 'c1',
        agentId: 'grace',
        name: 'Grace',
        title: 'Review the postcode change',
        waitsFor: null,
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

export const StartsWhenTheTurnEnds: Story = {};

export const Waiting: Story = {
  args: {
    calls: [
      {
        callId: 'c2',
        agentId: 'rosa',
        name: 'Rosa',
        title: 'Check the postcode rules for Germany and Japan',
        waitsFor:
          '1 monitor is still running — stop it with stop_monitor; another card is waiting for the user — let them answer it first',
      },
    ],
  },
};
