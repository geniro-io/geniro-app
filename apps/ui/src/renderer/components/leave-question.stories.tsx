import type { Meta, StoryObj } from '@storybook/react-vite';

import { LeaveQuestion } from './leave-question';

const meta = {
  title: 'Components/LeaveQuestion',
  component: LeaveQuestion,
  args: {
    loss: 'lost',
    onKeep: () => undefined,
    onLeave: () => undefined,
  },
  decorators: [(story) => <div className="h-[420px]">{story()}</div>],
} satisfies Meta<typeof LeaveQuestion>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EverythingLost: Story = {};

export const PartlyKept: Story = { args: { loss: 'partly-kept' } };
