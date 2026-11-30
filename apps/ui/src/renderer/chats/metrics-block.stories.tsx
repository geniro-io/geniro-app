import type { Meta, StoryObj } from '@storybook/react-vite';

import { MetricsCard } from './metrics-block';

const meta = {
  title: 'Chats/MetricsCard',
  component: MetricsCard,
  args: {
    metrics: {
      title: 'After the fix',
      metrics: [
        {
          label: 'Double charges',
          value: '0',
          delta: '−100% vs last week',
          sentiment: 'good',
          note: null,
        },
        {
          label: 'Retries per order',
          value: '1.3',
          delta: '−0.4',
          sentiment: 'good',
          note: null,
        },
        {
          label: 'Suite time',
          value: '14s',
          delta: '+2s',
          sentiment: 'bad',
          note: null,
        },
      ],
    },
  },
  decorators: [
    (story) => <div className="w-[760px] bg-background p-4">{story()}</div>,
  ],
} satisfies Meta<typeof MetricsCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reference: Story = {};

export const WithNotesAndNeutral: Story = {
  args: {
    metrics: {
      title: 'After the caching change',
      metrics: [
        {
          label: 'Coverage',
          value: '82%',
          delta: '+4 pts',
          sentiment: 'good',
          note: 'lines, not branches',
        },
        {
          label: 'p95 latency',
          value: '410ms',
          delta: '+90ms',
          sentiment: 'bad',
          note: null,
        },
        {
          label: 'Flaky tests',
          value: '0',
          delta: null,
          sentiment: 'neutral',
          note: null,
        },
      ],
    },
  },
};
