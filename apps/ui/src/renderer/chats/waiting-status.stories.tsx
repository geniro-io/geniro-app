import type { Meta, StoryObj } from '@storybook/react-vite';

import { inboxStoreOf } from '../__fixtures__/inbox-store';
import { WaitingStatus } from './waiting-status';

const meta = {
  title: 'Chats/WaitingStatus',
  component: WaitingStatus,
  args: {
    store: inboxStoreOf({
      counts: {
        needsYou: 5,
        questions: 2,
        approvals: 1,
        decisions: 1,
        failed: 1,
      },
    }),
    onJump: () => undefined,
  },
  // The bar's own surface, so the hover tone reads as it does in the app.
  decorators: [
    (story) => (
      <div className="flex h-11 items-center bg-sidebar px-2">{story()}</div>
    ),
  ],
} satisfies Meta<typeof WaitingStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EveryWait: Story = {};

export const OneApproval: Story = {
  args: { store: inboxStoreOf({ counts: { needsYou: 1, approvals: 1 } }) },
};

export const Compact: Story = { args: { compact: true } };

/** Nothing needs the user, so the line draws nothing. */
export const NothingWaiting: Story = {
  args: { store: inboxStoreOf() },
};
