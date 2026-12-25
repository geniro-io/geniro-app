import type { Meta, StoryObj } from '@storybook/react-vite';

import { RowActionsMenu } from './row-actions-menu';

const noop = (): void => {};

const meta = {
  title: 'Components/RowActionsMenu',
  component: RowActionsMenu,
  args: {
    label: 'Actions for Work',
    items: [
      { value: 'sign-out', label: 'Sign out' },
      { value: 'remove', label: 'Remove', tone: 'destructive' },
    ],
    onSelect: noop,
  },
  decorators: [(story) => <div className="h-[120px] p-[12px]">{story()}</div>],
} satisfies Meta<typeof RowActionsMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Disabled: Story = {
  args: { disabled: true },
};

/** Held open on a pick the screen is still reading the answer for. */
export const Held: Story = {
  args: {
    held: true,
    items: [
      { value: 'remove', label: 'Remove', hint: 'Checking…', busy: true },
    ],
  },
};

export const Empty: Story = {
  args: { items: [] },
};
