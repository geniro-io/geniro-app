import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../__stories__/sheet';
import { CountBadge } from './count-badge';

const meta = {
  title: 'Components/CountBadge',
  component: CountBadge,
  args: { count: 3, size: 'default' },
  argTypes: {
    count: { control: 'number' },
    size: { control: 'select', options: ['default', 'rail'] },
  },
} satisfies Meta<typeof CountBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Counts: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['3', '12', '99', '120']}
        rows={[
          {
            label: 'default',
            cells: [3, 12, 99, 120].map((count) => (
              <CountBadge count={count} />
            )),
          },
          {
            label: 'rail',
            cells: [3, 12, 99, 120].map((count) => (
              <CountBadge count={count} size="rail" />
            )),
          },
        ]}
      />
    </ThemePair>
  ),
};
