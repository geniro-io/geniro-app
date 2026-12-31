import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  backgroundJob,
  heldJobs,
  JOBS_NOW,
  LIMIT_HOLD,
  NO_BACKGROUND_JOBS,
  STAND_IN,
} from '../__fixtures__/background-jobs';
import { IDLE_CLI_LOGIN } from '../__fixtures__/cli-login';
import { BackgroundHolds, BackgroundStandIns } from './background-holds';

const meta = {
  title: 'Components/BackgroundHolds',
  component: BackgroundHolds,
  decorators: [
    (story) => (
      <div className="flex w-[336px] flex-col gap-[10px]">{story()}</div>
    ),
  ],
  args: {
    list: heldJobs(2),
    login: IDLE_CLI_LOGIN,
    now: JOBS_NOW,
    onPick: () => undefined,
    onOpenThread: () => undefined,
  },
} satisfies Meta<typeof BackgroundHolds>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WeeklyLimit: Story = {};

export const SignedOut: Story = {
  args: {
    list: heldJobs(1, {
      ...LIMIT_HOLD,
      cause: 'signed_out',
      window: null,
      usedPercent: null,
      resetsAt: null,
    }),
  },
};

export const GivenUp: Story = {
  args: {
    list: {
      ...NO_BACKGROUND_JOBS,
      failed: [
        backgroundJob({
          status: 'failed',
          account: STAND_IN.choice,
          error: 'the model is not available on this plan',
          lessons: null,
        }),
      ],
    },
  },
};

export const StandIn: Story = {
  render: ({ now, onPick }) => (
    <BackgroundStandIns
      list={{ ...NO_BACKGROUND_JOBS, standIns: [STAND_IN] }}
      now={now}
      onPick={onPick}
    />
  ),
};
