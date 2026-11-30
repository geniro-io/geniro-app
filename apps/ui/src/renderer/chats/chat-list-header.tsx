import { Ellipsis, FolderPlus, History, X } from 'lucide-react';
import * as React from 'react';

import { type QuickFilter, QuickFilters } from '../components/quick-filters';
import { Button } from '../components/ui/button';
import { Menu } from '../components/ui/menu';

export type ChatListFilter = 'all' | 'needs-you' | 'working';

const NEW_GROUP = 'new-group';
const CONTINUE_SESSION = 'continue-session';

/**
 * The chat list's 46px header: "Chats", the archive scope as a removable chip
 * beside it, then the filter, the rare actions behind ⋯ and the new-chat split
 * button; under it the quick filters All / Needs you N / Working N.
 */
export function ChatListHeader({
  archived,
  onLeaveArchive,
  leading,
  filterControl,
  newChat,
  onNewGroup,
  onContinueSession,
  filter,
  onFilter,
  needsYouCount,
  workingCount,
}: {
  /** The list shows the archive: the title carries a removable chip. */
  archived: boolean;
  onLeaveArchive: () => void;
  /** A control before the filter (the browser's chat search). */
  leading?: React.ReactNode;
  filterControl: React.ReactNode;
  newChat: React.ReactNode;
  onNewGroup: () => void;
  onContinueSession: () => void;
  filter: ChatListFilter;
  onFilter: (filter: ChatListFilter) => void;
  needsYouCount: number;
  workingCount: number;
}): React.JSX.Element {
  const [moreOpen, setMoreOpen] = React.useState(false);
  const moreRef = React.useRef<HTMLButtonElement | null>(null);
  const filters: QuickFilter<ChatListFilter>[] = [
    { id: 'all', label: 'All' },
    {
      id: 'needs-you',
      label: 'Needs you',
      count: needsYouCount,
      attention: true,
    },
    { id: 'working', label: 'Working', count: workingCount },
  ];
  return (
    <div data-slot="chat-list-header" className="flex shrink-0 flex-col">
      <div className="flex h-page-header items-center gap-[2px] pr-[8px] pl-[16px]">
        <span className="flex min-w-0 flex-1 items-center gap-[8px]">
          <span className="truncate text-[14px] font-semibold text-foreground">
            Chats
          </span>
          {archived ? (
            <span
              data-slot="archive-scope-chip"
              className="inline-flex h-[22px] shrink-0 items-center gap-[5px] rounded-[11px] bg-accent pr-[4px] pl-[8px] text-[11.5px] font-medium text-foreground">
              Archived
              <button
                type="button"
                aria-label="Leave the archive"
                title="Show active chats"
                onClick={onLeaveArchive}
                className="flex size-[16px] cursor-pointer items-center justify-center rounded-full text-hint transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground">
                <X aria-hidden="true" className="size-[11px]" />
              </button>
            </span>
          ) : null}
        </span>
        {leading}
        {filterControl}
        <Button
          ref={moreRef}
          type="button"
          variant="ghost"
          size="icon"
          data-menu-trigger
          aria-label="More list actions"
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          title="New group, continue a session"
          onClick={() => setMoreOpen((open) => !open)}>
          <Ellipsis className="shrink-0" />
        </Button>
        <Menu
          open={moreOpen}
          groups={[
            {
              items: [
                {
                  value: NEW_GROUP,
                  label: 'New group',
                  icon: <FolderPlus />,
                  action: true,
                },
                {
                  value: CONTINUE_SESSION,
                  label: 'Continue a session…',
                  icon: <History />,
                  action: true,
                },
              ],
            },
          ]}
          side="bottom"
          align="end"
          anchor="viewport"
          triggerRef={moreRef}
          onSelect={(value) => {
            setMoreOpen(false);
            if (value === NEW_GROUP) {
              onNewGroup();
            } else if (value === CONTINUE_SESSION) {
              onContinueSession();
            }
          }}
          onClose={() => setMoreOpen(false)}
        />
        {newChat}
      </div>
      <QuickFilters
        label="Show chats"
        filters={filters}
        value={filter}
        onSelect={onFilter}
        className="pr-[10px] pb-[6px] pl-[12px] max-sm:px-[14px] max-sm:pt-[2px]"
      />
    </div>
  );
}
