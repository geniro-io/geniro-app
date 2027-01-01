import type { Meta, StoryObj } from '@storybook/react-vite';

import { AgentsStartedRow } from './agents-started-row';

const meta = {
  title: 'Chats/AgentsStartedRow',
  component: AgentsStartedRow,
  args: {
    started: {
      agents: [
        {
          launchId: 'l1',
          name: 'tax-rules',
          agent: 'codex',
          words: 'do it with two agents',
        },
        {
          launchId: 'l2',
          name: 'promo-tests',
          agent: 'grok',
          words: 'do it with two agents',
        },
      ],
    },
  },
  decorators: [
    (story) => (
      <div className="w-[640px] max-w-full bg-background p-4">{story()}</div>
    ),
  ],
} satisfies Meta<typeof AgentsStartedRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AskedInWords: Story = {};

export const AfterStart: Story = {
  args: {
    started: {
      agents: meta.args.started.agents.map((agent) => ({
        ...agent,
        words: null,
      })),
    },
  },
};

export const TwoRequests: Story = {
  args: {
    started: {
      agents: [
        ...meta.args.started.agents,
        {
          launchId: 'l3',
          name: 'docs',
          agent: 'claude',
          words: 'and give the docs to a third',
        },
      ],
    },
  },
};
