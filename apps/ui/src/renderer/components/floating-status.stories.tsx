import type { Meta, StoryObj } from '@storybook/react-vite';

import { FloatingStatus, FloatingStatusCard } from './floating-status';

const meta = {
  title: 'Components/FloatingStatus',
  component: FloatingStatus,
} satisfies Meta<typeof FloatingStatus>;
export default meta;

export const OverAPage: StoryObj<typeof meta> = {
  args: {
    children: (
      <FloatingStatusCard>
        <p className="m-0 type-meta text-attention">
          Changed elsewhere — your edits are not saved
        </p>
      </FloatingStatusCard>
    ),
  },
  render: (args) => (
    <div className="flex h-[240px] w-[360px] flex-col bg-background">
      <div className="min-h-0 flex-1 overflow-y-auto p-[16px] text-foreground">
        {Array.from({ length: 12 }, (_, row) => (
          <p key={row}>Row {row + 1}</p>
        ))}
      </div>
      <FloatingStatus {...args} />
    </div>
  ),
};
