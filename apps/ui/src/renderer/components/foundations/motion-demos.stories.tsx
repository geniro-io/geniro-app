import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../../__stories__/sheet';
import { MotionDemos, MotionTable } from './motion-demos';

const meta = {
  title: 'Foundations/Motion',
  component: MotionDemos,
} satisfies Meta<typeof MotionDemos>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Motion: Story = {
  render: () => (
    <ThemePair>
      <div className="flex w-[600px] flex-col gap-[20px]">
        <MotionTable />
        <MotionDemos />
      </div>
    </ThemePair>
  ),
};

export const Playground: Story = {};
