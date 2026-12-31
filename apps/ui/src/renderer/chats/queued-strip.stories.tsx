import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  QueuedStrip,
  type QueuedStripMessage,
  QueueSummary,
} from './queued-strip';

const noop = (): void => {};

const queue: QueuedStripMessage[] = [
  {
    id: 'q1',
    text: 'Also check that refunds are not retried twice.',
    images: [],
  },
  {
    id: 'q2',
    text: 'Then open the pull request as a draft.',
    images: [],
  },
  {
    id: 'q3',
    text: 'Use the release branch for it.',
    images: [],
  },
];

const meta = {
  title: 'Chats/QueuedStrip',
  component: QueuedStrip,
  args: {
    owner: 'queued-strip',
    messages: queue,
    paused: false,
    turnInFlight: true,
    steerUnavailableReason: null,
    onEdit: noop,
    onRemove: noop,
    onReorder: noop,
    onSteer: noop,
  },
  decorators: [
    (story) => <div className="w-[760px] bg-background p-5">{story()}</div>,
  ],
} satisfies Meta<typeof QueuedStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ReferenceRows: Story = {};

export const BehindAnOpenQuestion: Story = {
  args: { awaitsAnswer: true },
};

export const Paused: Story = {
  args: { paused: true, turnInFlight: false, advancing: false },
};

export const SummaryOnTheShelf: Story = {
  render: () => (
    <div className="flex items-center gap-1.5">
      <QueueSummary count={3} paused={false} onTogglePause={noop} />
      <QueueSummary count={3} paused onTogglePause={noop} />
    </div>
  ),
};
