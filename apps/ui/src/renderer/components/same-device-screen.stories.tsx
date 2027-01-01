import type { Meta, StoryObj } from '@storybook/react-vite';

import { SameDeviceView } from './same-device-screen';

const HOUR_MS = 60 * 60_000;

function phone(id: string, usedHoursAgo: number, pairedHoursAgo: number) {
  return {
    id,
    label: 'iPhone',
    lastSeenAt: new Date(Date.now() - usedHoursAgo * HOUR_MS).toISOString(),
    pairedAt: new Date(Date.now() - pairedHoursAgo * HOUR_MS).toISOString(),
  };
}

const THREE = [
  phone('one', 0.1, 30),
  phone('two', 26, 400),
  phone('three', 700, 1400),
];

const meta = {
  title: 'Components/SameDeviceScreen',
  component: SameDeviceView,
  decorators: [(story) => <div className="h-[700px] w-[390px]">{story()}</div>],
  args: {
    devices: THREE,
    picked: null,
    failure: null,
    onPick: () => undefined,
    onNew: () => undefined,
  },
} satisfies Meta<typeof SameDeviceView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Several earlier phones: the one used last is asked about, the others wait behind a press. */
export const Three: Story = {};

/** The usual case: one earlier phone. */
export const One: Story = { args: { devices: THREE.slice(0, 1) } };

/** The answer is on its way; the others wait. */
export const Picked: Story = { args: { picked: 'one' } };

/** The Mac never got the answer: it can be given again. */
export const NoAnswer: Story = {
  args: {
    failure: {
      message: 'Your Mac isn’t answering. Is it on the same Wi-Fi?',
      final: false,
    },
  },
};

/** Too late: the phone stays a new device, and the one button goes on. */
export const TooLate: Story = {
  args: {
    failure: {
      message: 'Too late to pick: it is listed as a new device.',
      final: true,
    },
  },
};
