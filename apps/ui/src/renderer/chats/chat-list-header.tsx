import { Ellipsis, FolderPlus, History, X } from 'lucide-react';
import * as React from 'react';

import { type QuickFilter, QuickFilters } from '../components/quick-filters';
import { Button } from '../components/ui/button';
import { Menu, type MenuGroup } from '../components/ui/menu';
import {
  PHONE_TOUCH_BAR_CLASS,
  PHONE_TOUCH_REACH_TIGHT_CLASS,
} from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';

export type ChatListFilter = 'all' | 'waiting' | 'working';

const NEW_GROUP = 'new-group';
const CONTINUE_SESSION = 'continue-session';

/**
 * The chat list's 46px header: "Chats", the archive scope as a removable chip
 * beside it, then the filter, the rare actions behind ⋯ and the new-chat split
 * button; under it the quick filters All / Waiting N / Working N. On a phone
 * each action is a 44px tile, New chat is the page's pill, and the ⋯ sheet
 * also holds the saved configurations.
 */
export function ChatListHeader({
  archived,
  onLeaveArchive,
  leading,
  hideControl,
  cardsControl,
  filterControl,
  newChat,
  onNewGroup,
  onContinueSession,
  savedConfigurations,
  filter,
  onFilter,
  waitingCount,
  workingCount,
}: {
  /** The list shows the archive: the title carries a removable chip. */
  archived: boolean;
  onLeaveArchive: () => void;
  /** A control before the filter (the browser's chat search). */
  leading?: React.ReactNode;
  /** Puts the whole column away; a phone's list has none. */
  hideControl?: React.ReactNode;
  /** Hides and shows the Inbox's cards at the head of the list. */
  cardsControl?: React.ReactNode;
  filterControl: React.ReactNode;
  newChat: React.ReactNode;
  onNewGroup: () => void;
  onContinueSession: () => void;
  /** The saved configurations, listed in the ⋯ sheet on a phone. */
  savedConfigurations?: {
    groups: readonly MenuGroup[];
    onPick: (value: string) => void;
  };
  filter: ChatListFilter;
  onFilter: (filter: ChatListFilter) => void;
  /** How many things wait on the user; null while it is not known. */
  waitingCount: number | null;
  workingCount: number;
}): React.JSX.Element {
  const [moreOpen, setMoreOpen] = React.useState(false);
  const moreRef = React.useRef<HTMLButtonElement | null>(null);
  const narrow = useNarrowViewport();
  const phoneConfigs =
    narrow && savedConfigurations !== undefined
      ? savedConfigurations.groups
      : [];
  const filters: QuickFilter<ChatListFilter>[] = [
    { id: 'all', label: 'All' },
    {
      id: 'waiting',
      label: 'Waiting',
      count: waitingCount,
      attention: true,
    },
    { id: 'working', label: 'Working', count: workingCount },
  ];
  return (
    <div data-slot="chat-list-header" className="flex shrink-0 flex-col">
      <div
        className={cn(
          'flex h-page-header items-center gap-[2px] pr-[8px] pl-[16px] max-sm:h-[52px]',
          PHONE_TOUCH_BAR_CLASS,
        )}>
        <span className="flex min-w-0 flex-1 items-center gap-[8px]">
          <span className="truncate type-page-header text-foreground max-sm:type-phone-title">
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
                className={cn(
                  'flex size-[16px] cursor-pointer items-center justify-center rounded-full text-hint transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground',
                  PHONE_TOUCH_REACH_TIGHT_CLASS,
                )}>
                <X aria-hidden="true" className="size-[11px]" />
              </button>
            </span>
          ) : null}
        </span>
        {leading}
        {cardsControl}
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
            ...phoneConfigs,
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
            } else {
              savedConfigurations?.onPick(value);
            }
          }}
          onClose={() => setMoreOpen(false)}
        />
        {hideControl}
        {newChat}
      </div>
      <QuickFilters
        label="Show chats"
        filters={filters}
        value={filter}
        onSelect={onFilter}
        className="pr-[10px] pb-[6px] pl-[12px] max-sm:mt-[-4px] max-sm:mb-0 max-sm:px-[14px] max-sm:pt-[7px] max-sm:pb-[11px]"
      />
    </div>
  );
}
