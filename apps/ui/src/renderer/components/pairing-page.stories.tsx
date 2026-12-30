import type { Meta, StoryObj } from '@storybook/react-vite';

import { PairingPage } from './pairing-page';
import { Button } from './ui/button';

const meta = {
  title: 'Components/PairingPage',
  component: PairingPage,
  args: {
    title: 'Connect to your Mac',
    lead: 'On the Mac open Settings, then Phone access. Scan the code there, or type the number.',
    children: (
      <Button size="touch" className="mt-[22px]">
        Connect
      </Button>
    ),
  },
} satisfies Meta<typeof PairingPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The logo, one title, one line under it, then what to do. */
export const Playground: Story = {};

/** A phone's width. */
export const PhoneWidth: Story = {
  decorators: [(story) => <div className="h-[700px] w-[390px]">{story()}</div>],
};
