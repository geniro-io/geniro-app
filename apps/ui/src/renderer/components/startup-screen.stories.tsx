import type { Meta, StoryObj } from '@storybook/react-vite';

import { ChatListOutline } from '../chats/chat-list-outline';
import { StartupScreen } from './startup-screen';

const meta = {
  title: 'Components/StartupScreen',
  component: StartupScreen,
  args: {
    since: Date.now(),
    onRetry: () => undefined,
  },
  decorators: [(story) => <div className="h-[520px]">{story()}</div>],
} satisfies Meta<typeof StartupScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Starting: Story = {};

export const SlowStart: Story = {
  args: {
    since: Date.now() - 18_000,
  },
};

/** A phone that opens a chat straight away starts on the list under it. */
export const ChatListUnderAChat: Story = {
  render: () => <ChatListOutline waiting={null} explanation={null} />,
};

export const ChatListUnderAChatSlow: Story = {
  render: () => (
    <ChatListOutline
      waiting="Opening your chats · 18s"
      explanation="Taking longer than usual. A long history opens slowly right after a restart."
    />
  ),
};

export const UpdatingData: Story = {
  args: {
    since: Date.now() - 6_000,
    migrating: { id: '0002-rename-teams', step: 1, of: 2 },
  },
};

export const NoAnswerFromTheMac: Story = {
  args: {
    unreachable: true,
    reason:
      "Your Mac isn't answering. Check that it's awake, Geniro is open on it and this device is on the same network, then try again.",
  },
};

export const Failed: Story = {
  args: {
    reason: 'daemon exited during startup (code 1)',
  },
};
