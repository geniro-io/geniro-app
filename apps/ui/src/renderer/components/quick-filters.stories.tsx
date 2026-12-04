import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { type QuickFilter, QuickFilters } from './quick-filters';

type Filter = 'all' | 'waiting' | 'working' | 'done';

const FILTERS: QuickFilter<Filter>[] = [
  { id: 'all', label: 'All', count: 24 },
  { id: 'waiting', label: 'Waiting', count: 3, attention: true },
  { id: 'working', label: 'Working', count: 2 },
  { id: 'done', label: 'Done' },
];

function FilterDemo(): React.JSX.Element {
  const [value, setValue] = useState<Filter>('all');
  return (
    <QuickFilters
      label="Chats filter"
      filters={FILTERS}
      value={value}
      onSelect={setValue}
    />
  );
}

const meta = {
  title: 'Components/QuickFilters',
  component: QuickFilters,
  args: {
    label: 'Chats filter',
    filters: FILTERS,
    value: 'all',
    onSelect: () => {},
  },
} satisfies Meta<typeof QuickFilters>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <FilterDemo />,
};

/** Every filter with its count, the one on in the chips tone, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <FilterDemo />
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <FilterDemo />
      </PhoneWidth>
    </ThemePair>
  ),
};
