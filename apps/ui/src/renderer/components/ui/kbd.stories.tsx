import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../../__stories__/sheet';
import { Kbd } from './kbd';

const meta = {
  title: 'Primitives/Kbd',
  component: Kbd,
  args: { children: '⌘K', variant: 'line' },
  argTypes: {
    variant: { control: 'select', options: ['line', 'tone'] },
  },
} satisfies Meta<typeof Kbd>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Variants: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['Outlined', 'Filled']}
        rows={[
          {
            label: 'shortcut',
            cells: [
              <Kbd variant="line">⌘K</Kbd>,
              <Kbd variant="tone">⌥⌘L</Kbd>,
            ],
          },
          {
            label: 'two keys',
            cells: [
              <span className="flex items-center gap-1">
                <Kbd variant="line">⌘</Kbd>
                <Kbd variant="line">K</Kbd>
              </span>,
              <span className="flex items-center gap-1">
                <Kbd variant="tone">⌥</Kbd>
                <Kbd variant="tone">⌘</Kbd>
                <Kbd variant="tone">L</Kbd>
              </span>,
            ],
          },
        ]}
      />
    </ThemePair>
  ),
};
