import type { Meta, StoryObj } from '@storybook/react-vite';

import { heldJobs, JOBS_NOW } from '../__fixtures__/background-jobs';
import { BackgroundHoldCard } from './background-hold-card';
import { Button } from './ui/button';

const meta = {
  title: 'Components/BackgroundHoldCard',
  component: BackgroundHoldCard,
  decorators: [(story) => <div className="w-[336px]">{story()}</div>],
  args: {
    title: 'Claude · Default is at its weekly limit',
    line: 'These wait and run by themselves on Nov 25, 15:00.',
    jobs: heldJobs(2).active,
    suggestedReplies: true,
    now: JOBS_NOW,
    onOpenThread: () => undefined,
    children: (
      <Button type="button" variant="secondary" size="sm">
        Change account or model…
      </Button>
    ),
  },
} satisfies Meta<typeof BackgroundHoldCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AtItsLimit: Story = {};

export const ManyWaiting: Story = { args: { jobs: heldJobs(20).active } };

export const GivenUp: Story = {
  args: {
    tone: 'destructive',
    title: 'Couldn’t read a chat after 3 tries',
    line: 'Claude · PriceField: the model is not available on this plan',
    jobs: heldJobs(1).active,
    suggestedReplies: false,
    children: (
      <Button type="button" variant="secondary" size="sm">
        Try again…
      </Button>
    ),
  },
};
