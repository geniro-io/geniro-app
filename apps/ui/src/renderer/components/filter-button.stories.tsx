import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { FilterButton } from './filter-button';

function States(): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-[12px]">
      <FilterButton label="Filter" words="All projects" narrowed={false} />
      <FilterButton label="Filter" words="acme-web" narrowed />
      <FilterButton label="Filter" words={null} narrowed />
    </div>
  );
}

const meta = {
  title: 'Components/FilterButton',
  component: FilterButton,
  args: { label: 'Filter', words: 'All projects', narrowed: false },
} satisfies Meta<typeof FilterButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** With words and without, plain and narrowed, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <States />
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <States />
      </PhoneWidth>
    </ThemePair>
  ),
};
