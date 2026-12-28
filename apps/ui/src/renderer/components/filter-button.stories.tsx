import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { FilterButton } from './filter-button';

const meta = {
  title: 'Components/FilterButton',
  component: FilterButton,
  args: { label: 'Project', words: 'All projects', narrowed: false },
} satisfies Meta<typeof FilterButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** At rest, narrowed, open and as the glyph alone, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex items-center gap-[12px]">
        <FilterButton label="Project" words="All projects" narrowed={false} />
        <FilterButton label="Project" words="acme-web" narrowed />
        <FilterButton label="Project" words="acme-web" narrowed open />
        <FilterButton label="Project" words={null} narrowed />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <FilterButton label="Project" words={null} narrowed />
      </PhoneWidth>
    </ThemePair>
  ),
};
