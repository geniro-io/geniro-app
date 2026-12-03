import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth as PhoneColumn, ThemePair } from '../../__stories__/sheet';
import { PhoneType, TypeScale } from './type-scale';

const meta = {
  title: 'Foundations/Type',
  component: TypeScale,
} satisfies Meta<typeof TypeScale>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Scale: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[680px]">
        <TypeScale />
      </div>
    </ThemePair>
  ),
};

export const PhoneWidth: Story = {
  render: () => (
    <ThemePair>
      <PhoneColumn>
        <PhoneType />
      </PhoneColumn>
    </ThemePair>
  ),
};

export const Playground: Story = {};
