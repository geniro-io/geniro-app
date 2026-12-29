import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { LibraryGroup } from './library-group';

const atlas = { heading: 'Only in Atlas', color: 'blue' as const };

const placeholder = (
  <div className="rounded-card border border-border p-4 text-[13px]">Cards</div>
);

const meta = {
  title: 'Components/LibraryGroup',
  component: LibraryGroup,
  args: { project: null, children: placeholder },
} satisfies Meta<typeof LibraryGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => (
    <div className="w-[480px]">
      <LibraryGroup {...args} />
    </div>
  ),
};

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page" className="w-[480px]">
      <div className="flex flex-col gap-6">
        <LibraryGroup project={null}>{placeholder}</LibraryGroup>
        <LibraryGroup project={atlas}>{placeholder}</LibraryGroup>
        <LibraryGroup
          project={{
            ...atlas,
            heading:
              'Only in a project whose name is far longer than the column it sits in',
          }}>
          {placeholder}
        </LibraryGroup>
      </div>
    </ThemePair>
  ),
};
