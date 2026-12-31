import type { Meta, StoryObj } from '@storybook/react-vite';

import { FilterStrip } from './filter-strip';

const meta = {
  title: 'Components/FilterStrip',
  component: FilterStrip,
  args: {
    chips: [
      {
        key: 'who',
        label: 'Who can read it',
        value: 'Atlas, Delivery',
        onRemove: () => {},
      },
      {
        key: 'read',
        label: 'Last read',
        value: 'Not in 30 days',
        onRemove: () => {},
      },
    ],
    found: '9 documents',
    onClear: () => {},
  },
} satisfies Meta<typeof FilterStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Narrowed: Story = {};

export const Phone: Story = {
  decorators: [(story) => <div className="w-[360px]">{story()}</div>],
};

export const FoundOnly: Story = { args: { chips: [], found: '3 found' } };
