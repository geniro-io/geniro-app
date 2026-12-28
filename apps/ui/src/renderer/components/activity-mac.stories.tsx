import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { APP_PROCESSES } from '../__fixtures__/app-processes';
import { ActivityMac, type UsageMetric } from './activity-mac';

const MB = 1024 * 1024;
const NOW = Date.parse(APP_PROCESSES.sampledAt);

function Stateful(
  props: Omit<Parameters<typeof ActivityMac>[0], 'metric' | 'onMetricChange'>,
): React.JSX.Element {
  const [metric, setMetric] = useState<UsageMetric>('memory');
  return (
    <div className="w-[22.5rem] rounded-card border border-border bg-card p-[12px]">
      <ActivityMac {...props} metric={metric} onMetricChange={setMetric} />
    </div>
  );
}

const meta = {
  title: 'Components/ActivityMac',
  component: Stateful,
  args: {
    data: APP_PROCESSES,
    loading: false,
    error: null,
    receivedAt: null,
    now: NOW,
    canOpen: true,
    onOpenThread: () => undefined,
  },
} satisfies Meta<typeof Stateful>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const NothingRunning: Story = {
  args: {
    data: {
      ...APP_PROCESSES,
      threads: [],
      total: APP_PROCESSES.geniro ?? APP_PROCESSES.total,
    },
  },
};

/** A chat's agents left a dev server running, and gone chats left some too. */
export const DetachedAndLeftover: Story = {
  args: {
    data: {
      ...APP_PROCESSES,
      threads: [
        {
          runId: 'run-4',
          title: 'Spin up the web stand',
          agentKinds: [],
          agents: 0,
          detachedProcesses: 18,
          figures: { processes: 18, cpuPercent: 12.4, rssBytes: 3_480 * MB },
        },
        ...APP_PROCESSES.threads,
      ],
      leftover: { processes: 31, cpuPercent: 3.2, rssBytes: 5_900 * MB },
      total: { processes: 89, cpuPercent: 86.3, rssBytes: 13_543 * MB },
    },
  },
};

export const Reading: Story = {
  args: { data: null, loading: true },
};

/** The page reopened: the earlier figures say their time until new ones arrive. */
export const ReopenedOnAnEarlierReading: Story = {
  args: { receivedAt: 0 },
};

/** A reading failed: the last readable figures stay, with when they were read. */
export const ReadingFailed: Story = {
  args: {
    error: 'the process table could not be read — ps failed or timed out',
  },
};

/** The process table was never read, so there is nothing to keep. */
export const NeverRead: Story = {
  args: {
    data: {
      ...APP_PROCESSES,
      threads: [],
      geniro: null,
      leftover: null,
      total: { processes: 0, cpuPercent: 0, rssBytes: 0 },
      unavailableReason:
        'the process table could not be read — ps failed or timed out',
    },
  },
};

/** More chats than the list shows: the rest behind Show all. */
export const ManyChats: Story = {
  args: {
    data: {
      ...APP_PROCESSES,
      threads: Array.from({ length: 26 }, (_, index) => ({
        runId: `run-${index + 1}`,
        title: `Step ${index + 1} of the migration plan`,
        agentKinds: ['claude' as const],
        agents: 1,
        detachedProcesses: 0,
        figures: {
          processes: 3,
          cpuPercent: (index % 5) * 2.5,
          rssBytes: (900 - index * 30) * MB,
        },
      })),
    },
  },
};
