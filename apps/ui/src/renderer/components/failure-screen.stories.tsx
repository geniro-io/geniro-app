import type { Meta, StoryObj } from '@storybook/react-vite';
import { TriangleAlert, WifiOff } from 'lucide-react';

import { FailureScreen } from './failure-screen';

const meta = {
  title: 'Components/FailureScreen',
  component: FailureScreen,
  args: {
    icon: TriangleAlert,
    title: 'Geniro couldn’t start',
    text: 'Your chats are safe. Press Retry to start it again.',
    details: 'daemon exited during startup (code 1)',
    action: 'Retry',
    onAction: () => undefined,
  },
  decorators: [(story) => <div className="h-[520px]">{story()}</div>],
} satisfies Meta<typeof FailureScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** Nobody's failure: a Mac that sleeps or is on another network. */
export const Quiet: Story = {
  args: {
    icon: WifiOff,
    tone: 'quiet',
    title: 'Your Mac isn’t answering',
    text: 'Is it on, awake and on the same Wi-Fi? Geniro keeps trying by itself.',
  },
};

/** A phone's width: the buttons are full width, one under the other. */
export const PhoneWidth: Story = {
  ...Quiet,
  decorators: [(story) => <div className="h-[700px] w-[360px]">{story()}</div>],
};
