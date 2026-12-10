import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  dismissCardAction,
  ThreadCardActions,
  ThreadPopOutButton,
} from './thread-card-actions';

const noop = (): void => undefined;

const meta = {
  title: 'Components/ThreadCardActions',
  component: ThreadCardActions,
  args: {
    slot: 'story-thread',
    title: 'Case page: upload review',
    onOpen: noop,
    onGoTo: noop,
  },
  decorators: [
    (story) => (
      <div className="flex w-[520px] flex-wrap items-center gap-1">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof ThreadCardActions>;

export default meta;
type Story = StoryObj<typeof meta>;

export const CommandCenter: Story = {};

export const Phone: Story = {
  render: (args) => <ThreadCardActions {...args} />,
};

export const DoneCard: Story = {
  args: {
    secondary: [dismissCardAction('Case page: upload review', noop)],
  },
};

export const ChatsPage: Story = {
  render: (args) => <ThreadCardActions {...args} onOpen={null} />,
};

export const NewPopup: Story = {
  render: () => (
    <ThreadPopOutButton
      slot="story-thread"
      title="Case page: upload review"
      onPopOut={noop}
    />
  ),
};
