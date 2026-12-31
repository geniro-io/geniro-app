import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  backgroundJob,
  heldJobs,
  JOBS_NOW,
  LIMIT_HOLD,
  STAND_IN,
} from '../__fixtures__/background-jobs';
import { BackgroundChoice } from './background-choice';

const meta = {
  title: 'Components/BackgroundChoice',
  component: BackgroundChoice,
  decorators: [(story) => <div className="w-[336px]">{story()}</div>],
  args: {
    pick: { kind: 'account', account: LIMIT_HOLD.account },
    list: heldJobs(2),
    sources: {
      jobsApi: null,
      agentsApi: null,
      capabilities: null,
      capabilitiesLoading: false,
    },
    now: JOBS_NOW,
    onDone: () => undefined,
  },
} satisfies Meta<typeof BackgroundChoice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoAccountPicked: Story = {};

export const ManyWaiting: Story = { args: { list: heldJobs(20) } };

export const StandInInForce: Story = {
  args: { list: { ...heldJobs(0), holds: [], standIns: [STAND_IN] } },
};

export const TryAgain: Story = {
  args: {
    pick: {
      kind: 'failed',
      jobs: [backgroundJob({ status: 'failed', account: STAND_IN.choice })],
    },
  },
};
