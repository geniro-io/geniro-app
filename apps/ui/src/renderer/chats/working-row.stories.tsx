import type { Meta, StoryObj } from '@storybook/react-vite';

import { WorkingRow } from './live-row';

const meta = {
  title: 'Chats/WorkingRow',
  component: WorkingRow,
  args: { since: Date.now() - 8_000 },
  decorators: [
    (story) => (
      <div className="w-[720px] bg-background p-5">
        <div className="flex w-full flex-col gap-3">{story()}</div>
      </div>
    ),
  ],
} satisfies Meta<typeof WorkingRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Working: Story = {};

export const WritingACall: Story = {
  args: { writing: { tool: 'Edit', bytes: 86_200 } },
};

export const HeldOnBackgroundWork: Story = {
  args: { held: 2, since: Date.now() - 212_000 },
};
