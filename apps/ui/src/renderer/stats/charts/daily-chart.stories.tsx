import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';

import { ThemePair } from '../../__stories__/sheet';
import { toDayPoints } from '../chart-data';
import { DailyChartCard, TokensChartCard } from './daily-chart';

/** Thirty days of synthetic figures shaped like the step-10 mock (Oct 31 – Nov 29). */
const SPEND = [
  9.2, 23.6, 17.4, 24.1, 4.9, 5.6, 2.9, 5.0, 5.3, 25.8, 25.4, 15.4, 3.4, 3.8,
  17.4, 20.9, 13.2, 14.3, 5.4, 2.8, 14.6, 6.0, 20.2, 22.3, 11.9, 1.9, 6.0, 6.4,
  13.9, 17.2,
];

const DAYS = toDayPoints(
  SPEND.map((cost, index) => {
    const day = new Date(2026, 9, 31 + index);
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    return {
      date,
      totals: {
        turns: Math.round(cost * 3),
        costedTurns: Math.round(cost * 3),
        costUsd: cost,
        estimatedCostUsd: null,
        inputTokens: Math.round(cost * 4_200),
        outputTokens: Math.round(cost * 1_000),
        cacheReadTokens: null,
        cacheCreationTokens: null,
        thinkingTokens: null,
        workedMs: Math.round(cost * 420_000),
      },
      activity: {
        threadsCreated: Math.max(1, Math.round(cost / 3)),
        pullRequests: Math.round(cost / 8),
        linesAdded: Math.round(cost * 61),
        linesRemoved: Math.round(cost * 20),
        linesPartial: false,
        activeThreads: 0,
        threadsWithWorkedTime: 0,
        avgWorkedMs: null,
      },
    };
  }),
);

const meta = {
  title: 'Stats/DailyChartCard',
  component: DailyChartCard,
  args: {
    days: DAYS,
    metric: 'cost',
    onMetric: () => {},
    linesMeasured: true,
  },
  render: (args) => (
    <ThemePair surface="page">
      <div className="w-[1072px]">
        <DailyChartCard {...args} />
      </div>
    </ThemePair>
  ),
} satisfies Meta<typeof DailyChartCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Spent: Story = {};

export const Total: Story = {
  play: async ({ canvasElement }) => {
    for (const button of within(canvasElement).getAllByRole('button', {
      name: 'Total',
    })) {
      await userEvent.click(button);
    }
  },
};

export const AsTable: Story = {
  play: async ({ canvasElement }) => {
    for (const button of within(canvasElement).getAllByRole('button', {
      name: /table/i,
    })) {
      await userEvent.click(button);
    }
  },
};

export const Lines: Story = { args: { metric: 'lines' } };

/** Before the first read answers; its words change once the wait runs long. */
export const Waiting: Story = { args: { days: null, linesMeasured: false } };

export const PullRequests: Story = { args: { metric: 'pullRequests' } };

export const Chats: Story = { args: { metric: 'threads' } };

export const Phone: Story = {
  render: (args) => (
    <ThemePair surface="page">
      <div className="w-[358px]">
        <DailyChartCard {...args} />
      </div>
    </ThemePair>
  ),
};

export const Tokens: StoryObj<typeof TokensChartCard> = {
  render: () => (
    <ThemePair surface="page">
      <div className="w-[1072px]">
        <TokensChartCard days={DAYS} />
      </div>
    </ThemePair>
  ),
};
