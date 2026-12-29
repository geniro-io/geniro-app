import type { Meta, StoryObj } from '@storybook/react-vite';

import { OnYourMacValue } from './on-your-mac-value';

const meta = {
  title: 'Components/OnYourMacValue',
  component: OnYourMacValue,
  args: { value: 'When I archive a chat' },
  decorators: [(story) => <div className="w-[240px] p-[12px]">{story()}</div>],
} satisfies Meta<typeof OnYourMacValue>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** A setting with no value to read, only where it is changed. */
export const WithoutValue: Story = {
  args: { value: undefined },
};
