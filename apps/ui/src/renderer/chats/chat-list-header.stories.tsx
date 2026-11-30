import type { Meta, StoryObj } from '@storybook/react-vite';
import { Filter } from 'lucide-react';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { Button } from '../components/ui/button';
import { type ChatListFilter, ChatListHeader } from './chat-list-header';

const meta = {
  title: 'Chats/ChatListHeader',
  component: ChatListHeader,
} satisfies Meta<typeof ChatListHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

function Header({ archived }: { archived: boolean }): React.JSX.Element {
  const [filter, setFilter] = useState<ChatListFilter>('all');
  return (
    <div className="w-[280px] bg-sidebar">
      <ChatListHeader
        archived={archived}
        onLeaveArchive={() => {}}
        filterControl={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Filter chats">
            <Filter />
          </Button>
        }
        newChat={null}
        onNewGroup={() => {}}
        onContinueSession={() => {}}
        filter={filter}
        onFilter={setFilter}
        needsYouCount={3}
        workingCount={2}
      />
    </div>
  );
}

export const States: Story = {
  args: {} as never,
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-3">
        <Header archived={false} />
        <Header archived />
      </div>
    </ThemePair>
  ),
};
