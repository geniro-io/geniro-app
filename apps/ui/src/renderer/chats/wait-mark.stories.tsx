import type { Meta, StoryObj } from '@storybook/react-vite';

import { UnseenDot } from './wait-mark';

const meta = {
  title: 'Chats/UnseenDot',
  component: UnseenDot,
} satisfies Meta<typeof UnseenDot>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The unread dot beside a board card's Can't start: a reply, or a turn that failed. */
export const UnreadDots: Story = {
  render: () => (
    <ul className="m-0 flex list-none flex-col gap-2 p-0 text-xs">
      <li className="flex items-center gap-2">
        <UnseenDot />
        New reply
      </li>
      <li className="flex items-center gap-2">
        <UnseenDot kind="failed" />
        Turn failed
      </li>
    </ul>
  ),
};
