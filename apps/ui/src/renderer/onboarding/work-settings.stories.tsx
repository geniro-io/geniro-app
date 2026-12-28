import type { Meta, StoryObj } from '@storybook/react-vite';

import { WorkSettings } from './work-settings';

const meta = {
  title: 'Onboarding/WorkSettings',
  component: WorkSettings,
  args: {
    apis: null,
    enqueue: (write) => write(),
    onError: () => undefined,
  },
  decorators: [(story) => <div className="max-w-[680px]">{story()}</div>],
} satisfies Meta<typeof WorkSettings>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The second step: seven rows, and Import… off with no daemon to read from. */
export const Default: Story = {};

/** A phone-width column: the rows keep their controls under their labels. */
export const Narrow: Story = {
  decorators: [(story) => <div className="w-[390px]">{story()}</div>],
};
