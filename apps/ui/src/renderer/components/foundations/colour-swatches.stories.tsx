import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../../__stories__/sheet';
import {
  MeaningInUse,
  MeaningSwatches,
  SurfaceSwatches,
} from './colour-swatches';

const meta = {
  title: 'Foundations/Colours',
  component: SurfaceSwatches,
} satisfies Meta<typeof SurfaceSwatches>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Surfaces: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[600px]">
        <SurfaceSwatches />
      </div>
    </ThemePair>
  ),
};

export const ColourForMeaning: Story = {
  render: () => (
    <ThemePair>
      <div className="flex w-[600px] flex-col gap-[20px]">
        <MeaningSwatches />
        <MeaningInUse />
      </div>
    </ThemePair>
  ),
};

export const Playground: Story = {};
