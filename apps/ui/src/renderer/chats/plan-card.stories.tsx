import type { Meta, StoryObj } from '@storybook/react-vite';

import { PlanCard } from './plan-card';

const meta = {
  title: 'Chats/PlanCard',
  component: PlanCard,
  args: {
    requester: 'claude',
    plan: {
      title: 'Fix the stale session on sign-in',
      steps: [
        {
          title: 'Read the session check',
          detail: 'Find where the return address is read.',
        },
        {
          title: 'Clear the stale session first',
          detail: 'Sign the user out, then send them to sign-in.',
        },
        { title: 'Add a test for the redirect', detail: null },
      ],
    },
    verdict: null,
    expired: false,
    onRespond: () => {},
  },
  decorators: [
    (story) => (
      <div className="w-[560px] max-w-full bg-background p-3 text-foreground max-sm:w-full">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof PlanCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A plan waiting on the user: its steps, Approve plan and Decline. */
export const Pending: Story = {};

/** The plan the user approved, kept whole with its verdict at the foot. */
export const Approved: Story = {
  args: { verdict: true, verdictTime: '2026-11-30T15:06:00' },
};
