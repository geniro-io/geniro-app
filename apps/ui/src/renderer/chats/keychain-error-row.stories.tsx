import type { Meta, StoryObj } from '@storybook/react-vite';

import { KeychainErrorRow } from './keychain-error-row';

const meta = {
  title: 'Chats/KeychainErrorRow',
  component: KeychainErrorRow,
  args: {
    message: 'Not logged in · Please run /login',
    account: {
      agent: 'claude',
      login: 'unreadable',
      signIn: () => undefined,
      recheck: () => Promise.resolve(true),
    },
  },
  decorators: [
    (story) => (
      <div className="w-[720px] max-w-full bg-background p-5">{story()}</div>
    ),
  ],
} satisfies Meta<typeof KeychainErrorRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A turn refused because macOS withholds the login: the press asks it again. */
export const Refused: Story = {};
