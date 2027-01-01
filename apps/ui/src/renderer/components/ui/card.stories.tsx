import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../../__stories__/sheet';
import { Card } from './card';

const meta = {
  title: 'Primitives/Card',
  component: Card,
  args: {
    className: 'w-[320px]',
    children: null,
  },
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => (
    <Card {...args}>
      <p className="p-4 text-[13px]">Twelve entries are searchable.</p>
    </Card>
  ),
};

export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <Card className="w-[320px]">
        <p className="p-4 text-[13px]">Twelve entries are searchable.</p>
      </Card>
    </ThemePair>
  ),
};
