import type { Meta, StoryObj } from '@storybook/react-vite';

import { NavCount } from './nav-count';

const meta = {
  title: 'Components/NavCount',
  component: NavCount,
  args: { count: 3, className: 'static' },
  render: (args) => (
    <div className="flex items-center gap-6 rounded-md bg-sidebar p-4 text-sidebar-foreground">
      <NavCount {...args} />
    </div>
  ),
} satisfies Meta<typeof NavCount>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Capped: Story = { args: { count: 120 } };

/** What can wait is marked, not counted. */
export const Quiet: Story = { args: { quiet: true } };

export const Playground: Story = {};
