import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../../__stories__/sheet';
import { RadiusScale, SizeScale } from './size-scale';

const meta = {
  title: 'Foundations/Sizes',
  component: SizeScale,
} satisfies Meta<typeof SizeScale>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sizes: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[600px]">
        <SizeScale />
      </div>
    </ThemePair>
  ),
};

export const Radii: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[600px]">
        <RadiusScale />
      </div>
    </ThemePair>
  ),
};

export const Playground: Story = {};
