import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { SearchField } from './search-panel';

function SearchDemo({ initial }: { initial: string }): React.JSX.Element {
  const [value, setValue] = useState(initial);
  return (
    <SearchField
      label="Search settings"
      placeholder="Search settings"
      value={value}
      onValueChange={setValue}
      className="w-[420px]"
    />
  );
}

const meta = {
  title: 'Components/SearchPanel',
  component: SearchField,
  args: {
    label: 'Search settings',
    placeholder: 'Search settings',
    value: '',
    onValueChange: () => {},
  },
} satisfies Meta<typeof SearchField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <SearchDemo initial="" />,
};

/** Empty, showing its placeholder, and holding a query. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-2">
        <SearchDemo initial="" />
        <SearchDemo initial="archive" />
      </div>
    </ThemePair>
  ),
};
