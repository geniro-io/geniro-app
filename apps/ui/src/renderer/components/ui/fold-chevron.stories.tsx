import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../../__stories__/sheet';
import { FoldChevron } from './fold-chevron';

const meta = {
  title: 'Primitives/FoldChevron',
  component: FoldChevron,
  args: { open: false, className: 'size-[14px] text-hint' },
  argTypes: {
    open: { control: 'boolean' },
  },
} satisfies Meta<typeof FoldChevron>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Folded: Story = {
  args: { open: false },
  render: (args) => (
    <ThemePair>
      <StateGrid
        columns={['Folded']}
        rows={[{ label: 'fold', cells: [<FoldChevron {...args} />] }]}
      />
    </ThemePair>
  ),
};

export const Open: Story = {
  args: { open: true },
  render: (args) => (
    <ThemePair>
      <StateGrid
        columns={['Open']}
        rows={[{ label: 'fold', cells: [<FoldChevron {...args} />] }]}
      />
    </ThemePair>
  ),
};
