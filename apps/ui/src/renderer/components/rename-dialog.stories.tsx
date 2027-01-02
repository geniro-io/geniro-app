import type { Meta, StoryObj } from '@storybook/react-vite';

import { RenameDialog } from './rename-dialog';

const meta = {
  title: 'Components/RenameDialog',
  component: RenameDialog,
  args: {
    title: 'Rename machine',
    fieldLabel: 'Machine name',
    subject: { id: 'm-1', label: 'dev-server' },
    onRename: () => Promise.reject(new Error('The daemon is away')),
    onClose: () => undefined,
  },
  decorators: [(story) => <div className="h-[420px]">{story()}</div>],
} satisfies Meta<typeof RenameDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};
