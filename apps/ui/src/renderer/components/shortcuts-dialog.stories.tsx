import type { Meta, StoryObj } from '@storybook/react-vite';

import { ShortcutsDialog } from './shortcuts-dialog';

const meta = {
  title: 'Components/ShortcutsDialog',
  component: ShortcutsDialog,
  args: {
    open: true,
    onClose: () => undefined,
  },
} satisfies Meta<typeof ShortcutsDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Every shortcut, grouped by where it acts. */
export const Open: Story = {};
