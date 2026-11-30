import type { Meta, StoryObj } from '@storybook/react-vite';

import { ChartCard } from './chart-block';

const meta = {
  title: 'Chats/ChartCard',
  component: ChartCard,
  args: {
    chart: {
      title: 'Double charges per day',
      kind: 'bar',
      labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      series: [{ name: 'Double charges', values: [4, 6, 5, 8, 6, 2, 1] }],
      xLabel: null,
      yLabel: null,
    },
  },
  decorators: [
    (story) => <div className="w-[760px] bg-background p-4">{story()}</div>,
  ],
} satisfies Meta<typeof ChartCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reference: Story = {};
