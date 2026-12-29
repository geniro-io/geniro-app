import type { Meta, StoryObj } from '@storybook/react-vite';

import { dismissCardAction, ThreadCardActions } from './thread-card-actions';

const noop = (): void => undefined;

const meta = {
  title: 'Components/ThreadCardActions',
  component: ThreadCardActions,
  args: {
    slot: 'story-thread',
    title: 'Case page: upload review',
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

export const GoToThread: Story = {};

/** An icon alone, for a docked card's head. */
export const IconOnly: Story = { args: { iconOnly: true } };

export const Phone: Story = {
  render: (args) => <ThreadCardActions {...args} />,
};

export const DoneCard: Story = {
  args: {
    secondary: [dismissCardAction('Case page: upload review', noop)],
  },
};
