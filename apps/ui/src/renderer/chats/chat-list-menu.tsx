import {
  Archive,
  CalendarClock,
  CircleDashed,
  Folder,
  FolderPlus,
  Inbox,
  Layers,
  ListFilter,
  MessageCircleQuestion,
  MessageSquare,
  SlidersHorizontal,
  SquareTerminal,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';

import { CountBadge } from '../components/count-badge';
import { BottomSheet } from '../components/ui/bottom-sheet';
import { Button } from '../components/ui/button';
import { DateField } from '../components/ui/date-field';
import type { MenuGroup } from '../components/ui/menu';
import { Popover } from '../components/ui/popover';
import { PHONE_TOUCH_REACH_TALL_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import {
  type ActivityPreset,
  type ActivityWindow,
  customWindow,
  windowOfPreset,
} from './activity-window';
import { ComposerPanel, type PanelItem } from './composer-panel';
import { SIDEBAR_MENU_WIDTH } from './group-header';
import type { ChatListScope } from './use-chat-run';

export type ChatListFilter = 'all' | 'waiting' | 'working';

/** What the list shows, one choice at a time. */
export type ChatListShow =
  'all' | 'waiting' | 'working' | 'archive' | 'all-and-archive';

/** The one choice the list's state and scope stand for. */
export function chatListShowOf(
  filter: ChatListFilter,
  scope: ChatListScope,
): ChatListShow {
  if (filter !== 'all') {
    return filter;
  }
  return scope === 'archived'
    ? 'archive'
    : scope === 'all'
      ? 'all-and-archive'
      : 'all';
}

/** The state and the scope a choice stands for. */
export const CHAT_LIST_SHOW: Record<
  ChatListShow,
  { filter: ChatListFilter; scope: ChatListScope }
> = {
  all: { filter: 'all', scope: 'active' },
  waiting: { filter: 'waiting', scope: 'active' },
  working: { filter: 'working', scope: 'active' },
  archive: { filter: 'all', scope: 'archived' },
  'all-and-archive': { filter: 'all', scope: 'all' },
};

const SHOWS = [
  { value: 'all', label: 'All chats', icon: <MessageSquare /> },
  { value: 'waiting', label: 'Needs you', icon: <MessageCircleQuestion /> },
  { value: 'working', label: 'Working', icon: <CircleDashed /> },
  { value: 'archive', label: 'Archive', icon: <Archive /> },
  {
    value: 'all-and-archive',
    label: 'All chats and archive',
    icon: <Layers />,
  },
] as const satisfies readonly {
  value: ChatListShow;
  label: string;
  icon: React.ReactNode;
}[];

const PRESETS = [
  { value: 'any', label: 'Any time' },
  { value: 'today', label: 'Today' },
  { value: 'since-yesterday', label: 'Since yesterday' },
  { value: 'this-week', label: 'This week' },
  { value: 'custom', label: 'Custom range…' },
] as const satisfies readonly { value: ActivityPreset; label: string }[];

const ALL_PROJECTS = 'all-projects';

interface RangeDays {
  from: string;
  to: string;
}

function RangeForm({
  days: { from, to },
  onDays,
  onApply,
  onCancel,
}: {
  days: RangeDays;
  onDays: (days: RangeDays) => void;
  onApply: (window: ActivityWindow) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const range = customWindow(from, to);
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex flex-col gap-1 text-xs text-muted-foreground max-sm:text-[13px]">
        <span>From</span>
        <DateField
          aria-label="From"
          className="w-full"
          value={from}
          max={to || undefined}
          onChange={(day) => onDays({ from: day, to })}
        />
      </div>
      <div className="flex flex-col gap-1 text-xs text-muted-foreground max-sm:text-[13px]">
        <span>To</span>
        <DateField
          aria-label="To"
          className="w-full"
          value={to}
          min={from || undefined}
          onChange={(day) => onDays({ from, to: day })}
        />
      </div>
      <div className="flex justify-end gap-2 max-sm:pt-[4px] max-sm:[&>button]:h-touch max-sm:[&>button]:flex-1">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={range === null}
          onClick={() => {
            if (range !== null) {
              onApply(range);
            }
          }}>
          Apply
        </Button>
      </div>
    </div>
  );
}

/**
 * The chat list's one button: what it shows, by dates and project too, the
 * Needs you card, and the list's rare actions. While the list shows anything
 * but all chats the button carries the choice in words, with a ✕ that goes
 * back to all chats. While the card is hidden it wears the card's number.
 */
export function ChatListMenu({
  show,
  onShow,
  waitingCount,
  waitingFailed,
  workingCount,
  preset,
  onWindowChange,
  projects,
  projectId,
  onProjectChange,
  onReset,
  card,
  onNewGroup,
  onContinueSession,
  savedSetups,
}: {
  show: ChatListShow;
  onShow: (show: ChatListShow) => void;
  /** How many things wait on the user; null while it is not known. */
  waitingCount: number | null;
  /** What waits on the user could not be read. */
  waitingFailed: boolean;
  workingCount: number;
  preset: ActivityPreset;
  onWindowChange: (
    preset: ActivityPreset,
    window: ActivityWindow | null,
  ) => void;
  /** The projects of the listed chats, in the menu's order. */
  projects: readonly { id: string; name: string }[];
  /** The one project on show; null shows every chat. */
  projectId: string | null;
  onProjectChange: (projectId: string | null) => void;
  /** Back to all chats, of any time and project. */
  onReset: () => void;
  /** The Needs you card, hidden and shown on this device; null where there is none. */
  card: { shown: boolean; onChange: (shown: boolean) => void } | null;
  onNewGroup: () => void;
  onContinueSession: () => void;
  /** Phone: the saved setups, which a Mac has beside New chat. */
  savedSetups?: {
    groups: MenuGroup[];
    onPick: (value: string) => void;
  };
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [days, setDays] = useState<RangeDays>({ from: '', to: '' });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const phone = useNarrowViewport();
  const project = projects.find((entry) => entry.id === projectId);
  const presetLabel =
    PRESETS.find((entry) => entry.value === preset)?.label ?? 'Any time';
  const chosen = [
    show === 'all' ? null : SHOWS.find(({ value }) => value === show)!.label,
    preset === 'any' ? null : presetLabel.replace('…', ''),
    project?.name ?? null,
  ].filter((part) => part !== null);
  const narrowed = chosen.length > 0;
  const words = chosen.join(' · ');
  const hiddenCount =
    card === null || card.shown || waitingCount === null ? 0 : waitingCount;

  const hintOf = (value: ChatListShow): string | undefined => {
    if (value === 'waiting') {
      return waitingFailed
        ? 'Did not load'
        : waitingCount === null || waitingCount === 0
          ? undefined
          : String(waitingCount);
    }
    return value === 'working' && workingCount > 0
      ? String(workingCount)
      : undefined;
  };

  const narrowing: PanelItem[] = [
    {
      key: 'dates',
      label: 'Dates',
      icon: <CalendarClock />,
      hint: presetLabel.replace('…', ''),
      submenu: {
        value: preset,
        groups: [
          {
            items: PRESETS.map((entry) => ({
              ...entry,
              checked: entry.value === preset,
            })),
          },
        ],
        onSelect: (value) => {
          const picked = PRESETS.find((entry) => entry.value === value)?.value;
          if (picked === undefined) {
            return;
          }
          if (picked === 'custom') {
            setRangeOpen(true);
          } else {
            onWindowChange(
              picked,
              picked === 'any' ? null : windowOfPreset(picked, new Date()),
            );
          }
        },
      },
    },
    ...(projects.length === 0
      ? []
      : [
          {
            key: 'project',
            label: 'Project',
            icon: <Folder />,
            hint: project?.name ?? 'All',
            submenu: {
              value: project?.id ?? ALL_PROJECTS,
              groups: [
                {
                  items: [
                    { value: ALL_PROJECTS, label: 'All projects' },
                    ...projects.map(({ id, name }) => ({
                      value: id,
                      label: name,
                    })),
                  ],
                },
              ],
              onSelect: (value: string) =>
                onProjectChange(value === ALL_PROJECTS ? null : value),
            },
          },
        ]),
    ...(card === null
      ? []
      : [
          {
            key: 'card',
            label: 'Needs you card',
            icon: <Inbox />,
            switched: card.shown,
            onSelect: () => card.onChange(!card.shown),
          },
        ]),
  ];

  const applyRange = (window: ActivityWindow): void => {
    onWindowChange('custom', window);
    setRangeOpen(false);
  };
  const range = (
    <RangeForm
      days={days}
      onDays={setDays}
      onApply={applyRange}
      onCancel={() => setRangeOpen(false)}
    />
  );

  return (
    <span className="relative inline-flex max-w-full min-w-0 items-center">
      <span
        data-slot="chat-list-menu"
        className={cn(
          'inline-flex max-w-full min-w-0 items-center',
          narrowed && 'rounded-control bg-accent text-foreground',
        )}>
        <button
          ref={triggerRef}
          type="button"
          data-menu-trigger
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={narrowed ? `Filter chats: ${words}` : 'Filter chats'}
          title={narrowed ? words : 'Filter chats'}
          onClick={() => setOpen((was) => !was)}
          className={cn(
            'inline-flex h-[28px] min-w-[28px] cursor-pointer items-center justify-center gap-[6px] rounded-control text-muted-foreground transition-colors duration-fast ease-standard focus-outline is-hover:bg-accent is-hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground max-sm:h-touch max-sm:min-w-touch',
            narrowed &&
              'min-w-0 pl-[7px] text-[12.5px] font-medium text-foreground max-sm:h-[36px] max-sm:pl-[12px] max-sm:text-[14px]',
            narrowed && PHONE_TOUCH_REACH_TALL_CLASS,
          )}>
          <ListFilter
            aria-hidden="true"
            className="size-[15px] shrink-0 max-sm:size-[18px]"
          />
          {narrowed ? <span className="min-w-0 truncate">{words}</span> : null}
        </button>
        {narrowed ? (
          <button
            type="button"
            aria-label="Show all chats"
            title="Show all chats"
            onClick={onReset}
            className={cn(
              'flex h-[28px] w-[24px] shrink-0 cursor-pointer items-center justify-center rounded-control text-muted-foreground transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground max-sm:h-[36px] max-sm:w-touch',
              PHONE_TOUCH_REACH_TALL_CLASS,
            )}>
            <X
              aria-hidden="true"
              className="size-[13px] shrink-0 max-sm:size-[16px]"
            />
          </button>
        ) : null}
      </span>
      {hiddenCount > 0 ? (
        <CountBadge
          count={hiddenCount}
          size="rail"
          className={cn(
            'pointer-events-none absolute top-[-6px] max-sm:top-[2px]',
            narrowed
              ? 'left-[-6px] max-sm:top-[-6px]'
              : 'right-[-6px] max-sm:right-[2px]',
          )}
        />
      ) : null}
      <ComposerPanel
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        focusInside
        label="Show"
        panes={[
          {
            width: 252,
            sections: [
              {
                items: SHOWS.map(({ value, label, icon }) => {
                  const hint = hintOf(value);
                  return {
                    key: value,
                    label,
                    icon,
                    checked: value === show,
                    ...(hint === undefined ? {} : { hint }),
                    onSelect: () => onShow(value),
                  };
                }),
              },
              { divider: true, items: narrowing },
              {
                divider: true,
                items: [
                  {
                    key: 'new-group',
                    label: 'New group',
                    icon: <FolderPlus />,
                    onSelect: onNewGroup,
                  },
                  {
                    key: 'continue',
                    label: 'Continue a chat from terminal',
                    icon: <SquareTerminal />,
                    onSelect: onContinueSession,
                  },
                  ...(!phone || savedSetups === undefined
                    ? []
                    : [
                        {
                          key: 'setups',
                          label: 'Saved setups',
                          icon: <SlidersHorizontal />,
                          submenu: {
                            groups: savedSetups.groups,
                            onSelect: savedSetups.onPick,
                          },
                        },
                      ]),
                ],
              },
            ],
          },
        ]}
      />
      {phone ? (
        <BottomSheet
          open={rangeOpen}
          onClose={() => setRangeOpen(false)}
          title="Dates">
          {range}
        </BottomSheet>
      ) : (
        <Popover
          open={rangeOpen}
          onClose={() => setRangeOpen(false)}
          triggerRef={triggerRef}
          side="bottom"
          align="start"
          anchor="viewport"
          focusInside
          label="Dates"
          className={SIDEBAR_MENU_WIDTH}>
          {range}
        </Popover>
      )}
    </span>
  );
}
