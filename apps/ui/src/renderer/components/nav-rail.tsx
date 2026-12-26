import {
  BookOpen,
  CalendarClock,
  ChartColumn,
  Ellipsis,
  FolderGit2,
  KanbanSquare,
  type LucideIcon,
  MessageSquare,
  Plug,
  Settings,
  UsersRound as TeamIcon,
} from 'lucide-react';

import { RAIL_WIDTH } from '../../shared/contracts';
import { navAnnouncement, NavCount } from './nav-count';
import { cn } from './ui/utils';

/**
 * The top-level views. `more` is the phone's own page listing the views its
 * tabs leave out; the rail never shows it.
 */
export type AppView =
  | 'chats'
  | 'agents'
  | 'teams'
  | 'tasks'
  | 'scheduled'
  | 'projects'
  | 'knowledge'
  | 'mcp'
  | 'stats'
  | 'settings'
  | 'more';

export interface NavItem {
  view: AppView;
  /** The view's full name: the accessible name and the tooltip. */
  label: string;
  /** What a rail item or a tab prints under its icon. */
  shortLabel: string;
  icon: LucideIcon;
  /** What lies there can wait: it is marked by a dot, never by a figure. */
  quiet?: boolean;
  /** The practice tour's data-tour name on the rail. */
  tour?: string;
}

const ITEM: Record<AppView, NavItem> = {
  chats: {
    view: 'chats',
    label: 'Chats',
    shortLabel: 'Chats',
    icon: MessageSquare,
    tour: 'nav-chats',
  },
  agents: {
    view: 'agents',
    label: 'Agents',
    shortLabel: 'Agents',
    icon: TeamIcon,
  },
  teams: { view: 'teams', label: 'Teams', shortLabel: 'Teams', icon: TeamIcon },
  tasks: {
    view: 'tasks',
    label: 'Tasks',
    shortLabel: 'Tasks',
    icon: KanbanSquare,
  },
  scheduled: {
    view: 'scheduled',
    label: 'Scheduled',
    shortLabel: 'Scheduled',
    icon: CalendarClock,
  },
  projects: {
    view: 'projects',
    label: 'Projects',
    shortLabel: 'Projects',
    icon: FolderGit2,
    tour: 'nav-projects',
  },
  knowledge: {
    view: 'knowledge',
    label: 'Knowledge',
    shortLabel: 'Knowledge',
    icon: BookOpen,
  },
  mcp: {
    view: 'mcp',
    label: 'MCP servers',
    shortLabel: 'MCP',
    icon: Plug,
  },
  stats: {
    view: 'stats',
    label: 'Stats',
    shortLabel: 'Stats',
    icon: ChartColumn,
  },
  settings: {
    view: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    icon: Settings,
    quiet: true,
  },
  more: {
    view: 'more',
    label: 'More',
    shortLabel: 'More',
    icon: Ellipsis,
  },
};

const RAIL_TOP: readonly NavItem[] = [
  ITEM.chats,
  ITEM.agents,
  ITEM.tasks,
  ITEM.scheduled,
  ITEM.projects,
  ITEM.knowledge,
  ITEM.mcp,
  ITEM.stats,
];
const RAIL_BOTTOM: readonly NavItem[] = [ITEM.settings];

/** The destination a view stands under: the Teams tab is part of the Agents section. */
export function railViewOf(view: AppView): AppView {
  return view === 'teams' ? 'agents' : view;
}

/** One view's name and icon, as the rail draws them. */
export function navItem(view: AppView): NavItem {
  return ITEM[view];
}

/** Every destination the rail offers, in its order. */
export const NAV_ITEMS: readonly NavItem[] = [...RAIL_TOP, ...RAIL_BOTTOM];

/** The phone's four tabs. */
export const PHONE_TABS: readonly NavItem[] = [
  ITEM.chats,
  ITEM.tasks,
  ITEM.agents,
  ITEM.more,
];

/** What the phone's More page lists, in its order. */
export const MORE_ITEMS: readonly NavItem[] = [
  ITEM.scheduled,
  ITEM.projects,
  ITEM.knowledge,
  ITEM.mcp,
  ITEM.stats,
  ITEM.settings,
];

function NavButton({
  item,
  active,
  count,
  detail,
  onSelect,
}: {
  item: NavItem;
  active: boolean;
  count: number;
  detail: string | undefined;
  onSelect: (view: AppView) => void;
}): React.JSX.Element {
  const Icon = item.icon;
  return (
    <button
      type="button"
      data-slot="nav-item"
      data-tour={item.tour}
      aria-current={active ? 'page' : undefined}
      aria-label={navAnnouncement(item.label, count, detail)}
      title={navAnnouncement(item.label, 0, detail)}
      onClick={() => onSelect(item.view)}
      className={cn(
        'relative flex h-[46px] w-[54px] shrink-0 flex-col items-center justify-center gap-[3px] rounded-lg text-[10px] leading-[12px] font-medium transition-colors duration-fast ease-standard focus-outline',
        active
          ? 'bg-accent text-foreground'
          : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
      )}>
      <Icon
        aria-hidden="true"
        className={cn('size-[18px] shrink-0', active && 'text-primary')}
      />
      {/* Wider than the 54px item in the system font ("Knowledge"): it may
          spill into the rail's 5px margins, never be cut. */}
      <span aria-hidden="true" className="whitespace-nowrap tracking-[-0.01em]">
        {item.shortLabel}
      </span>
      {count > 0 ? (
        <NavCount
          count={count}
          quiet={item.quiet}
          className={
            item.quiet === true
              ? 'top-[4px] right-[calc(50%-14px)]'
              : 'top-[2px] right-[calc(50%-20px)]'
          }
        />
      ) : null}
    </button>
  );
}

/**
 * The app's left navigation on the desktop and a tablet: 64px, each view an
 * icon over its name, Settings at the bottom. It always stands at this width.
 */
export function NavRail({
  view,
  onNavigate,
  counts = {},
  details = {},
}: {
  view: AppView;
  onNavigate: (view: AppView) => void;
  /** What waits on the user, by destination. */
  counts?: Partial<Record<AppView, number>>;
  /** What a count is made of, by destination: the count's announcement and title. */
  details?: Partial<Record<AppView, string>>;
}): React.JSX.Element {
  const button = (item: NavItem): React.JSX.Element => (
    <NavButton
      key={item.view}
      item={item}
      active={railViewOf(view) === item.view}
      count={counts[item.view] ?? 0}
      detail={details[item.view]}
      onSelect={onNavigate}
    />
  );
  return (
    <nav
      aria-label="Main"
      data-slot="nav-rail"
      className="flex shrink-0 flex-col items-center gap-[2px] bg-window pt-[2px] pb-[10px]"
      style={{ width: RAIL_WIDTH }}>
      {RAIL_TOP.map(button)}
      <div className="mt-auto flex flex-col items-center gap-[2px]">
        {RAIL_BOTTOM.map(button)}
      </div>
    </nav>
  );
}
