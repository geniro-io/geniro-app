import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  inboxStoreOf,
  type InboxViewOverrides,
} from '../__fixtures__/inbox-store';
import type { InboxWait } from '../command-center/inbox-words';
import { WaitingStatus } from './waiting-status';

const meta = {
  title: 'Chats/WaitingStatus',
  // The bar's own surface, so the hover tone reads as it does in the app.
  decorators: [
    (story) => (
      <div className="flex h-11 items-center justify-end bg-sidebar px-2">
        {story()}
      </div>
    ),
  ],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const wait = (key: string, over: Partial<InboxWait> = {}): InboxWait => ({
  key,
  kind: 'question',
  chatRunId: key,
  title: 'Retry policy for the webhook queue',
  line: 'How should the webhook queue retry a failed delivery?',
  at: new Date(Date.now() - 9 * 60_000).toISOString(),
  still: null,
  ...over,
});

const bar = (overrides: InboxViewOverrides): Story => ({
  render: () => (
    <WaitingStatus
      store={inboxStoreOf(overrides)}
      onOpenThread={() => undefined}
      onOpenCard={() => undefined}
    />
  ),
});

export const EveryWait = bar({
  counts: {
    needsYou: 5,
    questions: 1,
    approvals: 1,
    decisions: 1,
    failed: 1,
    yours: 1,
  },
  waits: [
    wait('q'),
    wait('a', {
      kind: 'approval',
      title: 'Upgrade the payment SDK to v5',
      line: 'Run pnpm add @acme/pay@5',
    }),
    wait('d', {
      kind: 'decision',
      title: 'Accessibility pass on checkout',
      line: 'Decide on the last two: both need a darker brand orange.',
    }),
    wait('f', {
      kind: 'failed',
      title: 'Export orders as CSV',
      line: 'The turn failed.',
    }),
    wait('i', {
      kind: 'item',
      chatRunId: null,
      title: 'My to-dos',
      line: 'Call the bank about the refund limit',
    }),
  ],
});

export const OneApproval = bar({
  counts: { needsYou: 1, approvals: 1 },
  waits: [wait('a', { kind: 'approval' })],
});

export const Compact: Story = {
  render: () => (
    <WaitingStatus
      compact
      store={inboxStoreOf({ counts: { needsYou: 2, questions: 2 } })}
      onJump={() => undefined}
    />
  ),
};

/** Nothing needs the user, so the line draws nothing. */
export const NothingWaiting = bar({});
