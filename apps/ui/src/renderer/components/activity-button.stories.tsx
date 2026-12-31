import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { slotsScenario } from '../__fixtures__/agent-slots';
import { APP_PROCESSES } from '../__fixtures__/app-processes';
import {
  BACKGROUND_JOBS,
  heldJobs,
  JOBS_NOW,
  NO_BACKGROUND_JOBS,
} from '../__fixtures__/background-jobs';
import { IDLE_CLI_LOGIN } from '../__fixtures__/cli-login';
import { inboxStoreOf } from '../__fixtures__/inbox-store';
import { ActivityButton, type ActivityPage } from './activity-button';

const HISTORY = {
  jobs: [...BACKGROUND_JOBS.active, ...BACKGROUND_JOBS.finished],
  hasMore: true,
  loading: false,
  answered: true,
  error: null,
  loadMore: () => undefined,
};

const PROCESSES = {
  data: { ...APP_PROCESSES, kept: slotsScenario('longQueue').kept },
  error: null,
  loading: false,
  receivedAt: null,
};

function Stateful(
  props: Omit<
    Parameters<typeof ActivityButton>[0],
    'open' | 'onOpenChange' | 'page' | 'onPageChange'
  > & { startPage?: ActivityPage },
): React.JSX.Element {
  const { startPage = 'top', ...rest } = props;
  const [open, setOpen] = useState(true);
  const [page, setPage] = useState<ActivityPage>(startPage);
  return (
    <div className="flex h-[640px] justify-end bg-sidebar p-2">
      <ActivityButton
        {...rest}
        open={open}
        onOpenChange={setOpen}
        page={page}
        onPageChange={setPage}
      />
    </div>
  );
}

const meta = {
  title: 'Components/ActivityButton',
  component: Stateful,
  args: {
    store: inboxStoreOf({
      working: [
        {
          runId: 'run-1',
          title: 'Move the billing tables to the new schema',
          status: 'running',
          text: 'Working',
        },
        {
          runId: 'run-2',
          title: 'Watch the release build',
          status: 'monitoring',
          text: 'Waiting on a monitor',
        },
      ],
    }),
    jobs: { data: BACKGROUND_JOBS, error: null, retry: () => undefined },
    history: HISTORY,
    processes: PROCESSES,
    slots: slotsScenario('longQueue').slots,
    now: JOBS_NOW,
    onOpenThread: () => undefined,
    onReview: () => undefined,
  },
} satisfies Meta<typeof Stateful>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Working: Story = {};

export const Idle: Story = {
  args: {
    store: inboxStoreOf({ working: [] }),
    jobs: {
      data: { ...BACKGROUND_JOBS, active: [], running: 0 },
      error: null,
      retry: () => undefined,
    },
    slots: slotsScenario('free').slots,
  },
};

export const AtAnAccountsLimit: Story = {
  args: {
    jobs: { data: heldJobs(3), error: null, retry: () => undefined },
    background: {
      jobsApi: null,
      agentsApi: null,
      capabilities: null,
      capabilitiesLoading: false,
      login: IDLE_CLI_LOGIN,
    },
  },
};

export const NothingYet: Story = {
  args: {
    store: inboxStoreOf({ working: [] }),
    jobs: { data: NO_BACKGROUND_JOBS, error: null, retry: () => undefined },
  },
};

export const Loading: Story = {
  args: {
    store: inboxStoreOf({ working: null }),
    jobs: { data: null, error: null, retry: () => undefined },
    processes: { ...PROCESSES, data: null, loading: true },
    slots: null,
  },
};

export const Failed: Story = {
  args: {
    jobs: {
      data: null,
      error: 'Error: connect ECONNREFUSED',
      retry: () => undefined,
    },
  },
};

export const ThisMac: Story = { args: { startPage: 'mac' } };

export const AgentsAtWork: Story = { args: { startPage: 'work' } };

export const AgentsOnStandby: Story = { args: { startPage: 'standby' } };

export const Finished: Story = { args: { startPage: 'finished' } };

export const NothingFinished: Story = {
  args: {
    startPage: 'finished',
    history: { ...HISTORY, jobs: [], hasMore: false },
  },
};
