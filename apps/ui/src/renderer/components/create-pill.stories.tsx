import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth } from '../__stories__/sheet';
import { CreatePill } from './create-pill';

const meta = {
  title: 'Components/CreatePill',
  component: CreatePill,
  args: { label: 'New chat', onPress: () => undefined },
  // Drawn below `sm` only: narrow the canvas to a phone's width.
  render: (args) => (
    <PhoneWidth>
      <div className="relative h-[220px]">
        <CreatePill {...args} />
      </div>
    </PhoneWidth>
  ),
} satisfies Meta<typeof CreatePill>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Disabled: Story = { args: { disabled: true } };
