import type { Meta, StoryObj } from '@storybook/react-vite';

import { MemoryLeaveQuestion } from './memory-leave-question';

const meta = {
  title: 'Components/MemoryLeaveQuestion',
  component: MemoryLeaveQuestion,
  args: {
    editor: { leaving: true, stay: () => undefined, discard: () => undefined },
  },
  decorators: [(story) => <div className="h-[420px]">{story()}</div>],
} satisfies Meta<typeof MemoryLeaveQuestion>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Asking: Story = {};
