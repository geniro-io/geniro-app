import type { Meta, StoryObj } from '@storybook/react-vite';

import { AutoCompactHint, ContextMeter } from './context-meter';

const meta = {
  title: 'Chats/ContextMeter',
  component: ContextMeter,
  args: {
    contextTokens: 32_000,
    contextWindowTokens: 200_000,
    withFigures: true,
  },
  decorators: [
    (story) => (
      <div className="flex h-[120px] items-end bg-background p-4">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof ContextMeter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Idle: Story = {};

export const WorkingOnAMillionWindow: Story = {
  args: { contextTokens: 156_000, contextWindowTokens: 1_000_000 },
};

export const Filling: Story = {
  args: { contextTokens: 144_000, contextWindowTokens: 200_000 },
};

export const NearLimit: Story = {
  args: { contextTokens: 182_000, contextWindowTokens: 200_000 },
  render: (args) => (
    <div className="flex flex-col gap-1">
      <ContextMeter {...args} />
      <AutoCompactHint fraction={0.91} autoCompactPercent={90} />
    </div>
  ),
};
