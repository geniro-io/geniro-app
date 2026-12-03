import type { Meta, StoryObj } from '@storybook/react-vite';

import { MoveInSettings } from './move-in-settings';

const meta = {
  title: 'Onboarding/MoveInSettings',
  component: MoveInSettings,
  args: {
    apis: null,
    enqueue: (write) => write(),
    onError: () => undefined,
  },
  decorators: [(story) => <div className="max-w-[680px]">{story()}</div>],
} satisfies Meta<typeof MoveInSettings>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The first step's group: four rows, and Import… off with no daemon to read from. */
export const Default: Story = {};

/** A phone-width column: the rows keep their controls under their labels. */
export const Narrow: Story = {
  decorators: [(story) => <div className="w-[390px]">{story()}</div>],
};
