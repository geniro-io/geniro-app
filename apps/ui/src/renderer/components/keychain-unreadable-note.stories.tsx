import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { KeychainUnreadableNote } from './keychain-unreadable-note';

const meta = {
  title: 'Components/KeychainUnreadableNote',
  component: KeychainUnreadableNote,
  args: { agent: 'Claude' },
} satisfies Meta<typeof KeychainUnreadableNote>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Both: Story = {
  render: () => (
    <ThemePair surface="block">
      <div className="w-[480px]">
        <KeychainUnreadableNote agent="Claude" />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <KeychainUnreadableNote agent="Cursor (legacy)" />
    </PhoneWidth>
  ),
};
