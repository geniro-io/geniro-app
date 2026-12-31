import type { Meta, StoryObj } from '@storybook/react-vite';

import { AgentsStartedRow } from './agents-started-row';

const meta = {
  title: 'Chats/AgentsStartedRow',
  component: AgentsStartedRow,
  args: {
    started: {
      agents: [
        { launchId: 'l1', name: 'tax-rules', agent: 'codex' },
        { launchId: 'l2', name: 'promo-tests', agent: 'grok' },
      ],
      words: 'do it with two agents',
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
  args: { started: { ...meta.args.started, words: null } },
};
