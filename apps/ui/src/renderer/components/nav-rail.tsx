import {
  BookOpen,
  CalendarClock,
  FolderGit2,
  Hexagon,
  KanbanSquare,
  type LucideIcon,
  MessageSquare,
  Plug,
  Settings,
  UserRound,
  UsersRound as TeamIcon,
} from 'lucide-react';

import { RAIL_WIDTH } from '../../shared/contracts';
import { navAnnouncement, NavCount } from './nav-count';
import { cn } from './ui/utils';

/** Every page with an address of its own. A section of the navigation holds one or several. */
export type AppView =
  | 'chats'
  | 'agents'
  | 'teams'
  | 'tasks'
  | 'initiatives'
  | 'scheduled'
  | 'projects'
  | 'knowledge'
  | 'mcp'
  | 'settings';

export interface NavItem {
  view: AppView;
  label: string;
  icon: LucideIcon;
  /** Its glyph as one page of its section, where the section's own is another page's too. */
  pageIcon?: LucideIcon;
  /** What lies there can wait: it is marked by a dot, never by a figure. */
  quiet?: boolean;
  /** The practice tour's data-tour name on the rail. */
  tour?: string;
}

const ITEM: Record<AppView, NavItem> = {
  chats: {
    view: 'chats',
    label: 'Chats',
    icon: MessageSquare,
    tour: 'nav-chats',
  },
  agents: {
    view: 'agents',
    label: 'Agents',
    icon: TeamIcon,
    pageIcon: UserRound,
  },
  teams: { view: 'teams', label: 'Teams', icon: TeamIcon },
  tasks: {
    view: 'tasks',
    label: 'Tasks',
    icon: KanbanSquare,
  },
  initiatives: {
    view: 'initiatives',
    label: 'Initiatives',
    icon: Hexagon,
  },
  scheduled: {
    view: 'scheduled',
    label: 'Scheduled',
    icon: CalendarClock,
  },
  projects: {
    view: 'projects',
    label: 'Projects',
    icon: FolderGit2,
    tour: 'nav-projects',
  },
  knowledge: {
    view: 'knowledge',
    label: 'Knowledge',
    icon: BookOpen,
  },
  mcp: {
    view: 'mcp',
    label: 'Connections',
    icon: Plug,
  },
  settings: {
    view: 'settings',
    label: 'Settings',
    icon: Settings,
    quiet: true,
  },
};

const RAIL_TOP: readonly NavItem[] = [
  ITEM.chats,
  ITEM.tasks,
  ITEM.projects,
  ITEM.agents,
];
const RAIL_BOTTOM: readonly NavItem[] = [ITEM.settings];

/** The app's five sections: the rail's items and a phone's tabs, in their order. */
export const NAV_ITEMS: readonly NavItem[] = [...RAIL_TOP, ...RAIL_BOTTOM];

/** The pages of the sections that hold several, the section's own first. */
const SECTION_PAGES: readonly (readonly NavItem[])[] = [
  [ITEM.tasks, ITEM.initiatives, ITEM.scheduled],
  [ITEM.agents, ITEM.teams, ITEM.knowledge, ITEM.mcp],
];

/** The pages of the section `view` stands in, itself alone in a section of one. */
export function sectionPages(view: AppView): readonly NavItem[] {
  return (
    SECTION_PAGES.find((pages) => pages.some((page) => page.view === view)) ?? [
      ITEM[view],
    ]
  );
}

/** The section a view stands in, by its first page. */
export function sectionOf(view: AppView): AppView {
  return sectionPages(view)[0]!.view;
}

/** One view's name and icon. */
export function navItem(view: AppView): NavItem {
  return ITEM[view];
}

/** What waits in a whole section: its pages' counts summed and their words joined. */
export function sectionWaits(
  view: AppView,
  counts: NavCounts,
  details: NavDetails,
): { count: number; detail: string | undefined } {
  const pages = sectionPages(view);
  return {
    count: pages.reduce((sum, page) => sum + (counts[page.view] ?? 0), 0),
    detail:
      pages
        .map((page) => details[page.view])
        .filter((detail) => detail !== undefined)
        .join(' · ') || undefined,
  };
}

/** What waits on the user, by page. */
export type NavCounts = Partial<Record<AppView, number>>;
/** What a count is made of, by page: the count's announcement and title. */
export type NavDetails = Partial<Record<AppView, string>>;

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
        'relative flex h-[50px] w-[56px] shrink-0 flex-col items-center justify-center gap-[3px] rounded-lg text-[11px] leading-[14px] font-medium transition-colors duration-fast ease-standard focus-outline',
        active
          ? 'bg-secondary text-foreground'
          : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
      )}>
      <Icon
        aria-hidden="true"
        className={cn('size-[20px] shrink-0', active && 'text-primary')}
      />
      <span aria-hidden="true" className="whitespace-nowrap">
        {item.label}
      </span>
      {count > 0 ? (
        <NavCount
          count={count}
          quiet={item.quiet}
          className={
            item.quiet === true
              ? 'top-[4px] right-[calc(50%-14px)]'
              : 'top-[2px] left-[calc(50%+4px)]'
          }
        />
      ) : null}
    </button>
  );
}

/**
 * The app's left navigation on the desktop and a tablet: 64px, each section an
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
  counts?: NavCounts;
  /** What a count is made of, by destination: the count's announcement and title. */
  details?: NavDetails;
}): React.JSX.Element {
  const button = (item: NavItem): React.JSX.Element => (
    <NavButton
      key={item.view}
      item={item}
      active={sectionOf(view) === item.view}
      {...sectionWaits(item.view, counts, details)}
      onSelect={onNavigate}
    />
  );
  return (
    <nav
      aria-label="Main"
      data-slot="nav-rail"
      className="flex shrink-0 flex-col items-center gap-[4px] bg-window pt-[2px] pb-[10px]"
      style={{ width: RAIL_WIDTH }}>
      {RAIL_TOP.map(button)}
      <div className="mt-auto flex flex-col items-center gap-[4px]">
        {RAIL_BOTTOM.map(button)}
      </div>
    </nav>
  );
}
