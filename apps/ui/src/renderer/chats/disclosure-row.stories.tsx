import type { Meta, StoryObj } from '@storybook/react-vite';
import { LogIn, RotateCw } from 'lucide-react';

import { DisclosureRow } from './disclosure-row';

const meta = {
  title: 'Chats/DisclosureRow',
  component: DisclosureRow,
  args: {
    caption: 'error',
    message:
      'Run interrupted — the daemon stopped while this turn was running\nThe conversation is kept. Retry carries on from this point.',
    recovery: {
      label: 'Retry',
      icon: <RotateCw aria-hidden="true" className="size-3.5 shrink-0" />,
      title: 'Carry on from this failure — the conversation is kept',
      onClick: () => undefined,
    },
  },
  decorators: [
    (story) => (
      <div className="w-[720px] bg-background p-5">
        <div className="flex w-full flex-col gap-3">{story()}</div>
      </div>
    ),
  ],
} satisfies Meta<typeof DisclosureRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FailedTurn: Story = {};

export const FailedWithoutCure: Story = {
  args: { recovery: undefined, message: 'Provider returned 429: rate limited' },
};

export const SignInNeeded: Story = {
  args: {
    caption: 'cursor',
    message: 'cursor is signed out — sign in to carry on with this chat.',
    recovery: {
      label: 'Sign in',
      icon: <LogIn aria-hidden="true" className="size-3.5 shrink-0" />,
      title: 'Sign this agent back in — it runs here and opens your browser',
      onClick: () => undefined,
    },
  },
};
