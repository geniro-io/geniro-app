import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../../__stories__/sheet';
import { Skeleton } from './skeleton';

const meta = {
  title: 'Primitives/Skeleton',
  component: Skeleton,
  args: { variant: 'line', className: 'w-40' },
} satisfies Meta<typeof Skeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="block">
      <div className="flex w-[280px] flex-col gap-3">
        <Skeleton className="w-24" />
        <Skeleton className="w-full" />
        <Skeleton variant="block" className="h-16 w-full" />
        <Skeleton variant="button" />
      </div>
    </ThemePair>
  ),
};
