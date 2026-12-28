import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef } from 'react';

import { RestartPopover } from './restart-popover';
import { Button } from './ui/button';

const meta = {
  title: 'Components/RestartPopover',
  component: RestartPopover,
  args: {
    open: true,
    onClose: () => undefined,
    triggerRef: { current: null },
    version: '1.49.0',
    onRelaunch: () => undefined,
  },
  render: function Anchored(args) {
    const triggerRef = useRef<HTMLButtonElement>(null);
    return (
      <div className="flex justify-end">
        <Button ref={triggerRef}>Restart to update</Button>
        <RestartPopover {...args} triggerRef={triggerRef} />
      </div>
    );
  },
} satisfies Meta<typeof RestartPopover>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ChatsAtWork: Story = {
  args: { countWorking: () => Promise.resolve(2) },
};

export const NobodyAtWork: Story = {
  args: { countWorking: () => Promise.resolve(0) },
};

/** The daemon does not answer: the card promises nothing about the count. */
export const NotKnown: Story = {
  args: { countWorking: () => Promise.resolve(null) },
};
