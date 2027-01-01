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
import { CountBadge } from './count-badge';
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
  /** The practice tour's data-tour name in the menu. */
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
    label: 'MCP servers',
    icon: Plug,
  },
  settings: {
    view: 'settings',
    label: 'Settings',
    icon: Settings,
    quiet: true,
  },
};

/** The menu’s sections from the top, and the one at its foot. */
export const NAV_TOP: readonly NavItem[] = [
  ITEM.chats,
  ITEM.tasks,
  ITEM.projects,
  ITEM.agents,
];
export const NAV_BOTTOM: readonly NavItem[] = [ITEM.settings];

/** The app's five sections: the menu's and a phone's tabs, in their order. */
export const NAV_ITEMS: readonly NavItem[] = [...NAV_TOP, ...NAV_BOTTOM];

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

/** What waits on several pages together: their counts summed and their words joined. */
export function pagesWait(
  pages: readonly NavItem[],
  counts: NavCounts,
  details: NavDetails,
): { count: number; detail: string | undefined } {
  return {
    count: pages.reduce((sum, page) => sum + (counts[page.view] ?? 0), 0),
    detail:
      pages
        .map((page) => details[page.view])
        .filter((detail) => detail !== undefined)
        .join(' · ') || undefined,
  };
}

/** What waits in a whole section. */
export function sectionWaits(
  view: AppView,
  counts: NavCounts,
  details: NavDetails,
): { count: number; detail: string | undefined } {
  return pagesWait(sectionPages(view), counts, details);
}

/** What waits on the user, by page. */
export type NavCounts = Partial<Record<AppView, number>>;
/** What a count is made of, by page: the count's announcement and title. */
export type NavDetails = Partial<Record<AppView, string>>;

/**
 * One row of the navigation: a section or a page of one. What waits stands
 * before the fold chevron, or at the row's end where there is none.
 */
export function NavRow({
  item,
  icon = item.icon,
  current = false,
  leads = false,
  nested = false,
  count = 0,
  detail,
  onSelect,
  fold,
}: {
  item: NavItem;
  icon?: LucideIcon;
  /** The page on show. */
  current?: boolean;
  /** The section the page on show stands in. */
  leads?: boolean;
  /** A page under its section. */
  nested?: boolean;
  count?: number;
  detail?: string;
  onSelect: (view: AppView) => void;
  fold?: React.ReactNode;
}): React.JSX.Element {
  const Icon = icon;
  return (
    <div
      className={cn(
        'relative flex h-[30px] shrink-0 items-center rounded-control transition-colors duration-fast ease-standard',
        current ? 'bg-foreground/10' : 'is-hover:bg-foreground/5',
      )}>
      <button
        type="button"
        data-slot="nav-row"
        data-nav={item.view}
        data-tour={item.tour}
        aria-current={current ? 'page' : undefined}
        aria-label={navAnnouncement(item.label, count, detail)}
        onClick={() => onSelect(item.view)}
        className={cn(
          'flex h-full min-w-0 flex-1 cursor-pointer items-center gap-[9px] rounded-control text-left text-[13px] focus-outline-inset',
          nested ? 'pl-[20px]' : 'pl-[8px]',
          fold === undefined ? 'pr-[8px]' : 'pr-[2px]',
          current || leads
            ? 'font-medium text-foreground'
            : 'text-muted-foreground',
        )}>
        <Icon
          aria-hidden="true"
          className={cn(
            'size-[16px] shrink-0',
            nested && !current && 'text-hint',
          )}
        />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {count === 0 ? null : (
          <span title={detail} className="flex shrink-0 items-center">
            {item.quiet === true ? (
              <NavCount count={count} quiet className="static" />
            ) : (
              <CountBadge count={count} />
            )}
          </span>
        )}
      </button>
      {fold}
    </div>
  );
}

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
      data-nav={item.view}
      data-tour={item.tour}
      aria-current={active ? 'page' : undefined}
      aria-label={navAnnouncement(item.label, count, detail)}
      aria-keyshortcuts="ArrowRight"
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
              : cn('top-[2px]', count > 99 ? 'right-0' : 'left-[calc(50%+4px)]')
          }
        />
      ) : null}
    </button>
  );
}

/**
 * The app's navigation folded to 64px: each section an icon over its name,
 * Settings at the bottom. What opens the whole menu from it: `main-menu`.
 */
export function NavRail({
  view,
  onNavigate,
  counts = {},
  details = {},
  head,
  foot,
}: {
  view: AppView;
  onNavigate: (view: AppView) => void;
  /** What waits on the user, by destination. */
  counts?: NavCounts;
  /** What a count is made of, by destination: the count's announcement and title. */
  details?: NavDetails;
  /** Over the tiles: the logo where no title bar holds it. */
  head?: React.ReactNode;
  /** Under Settings: the menu's own button where no title bar holds it. */
  foot?: React.ReactNode;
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
      {head}
      {/* The padding, paid back by the margin, keeps a tile's focus ring unclipped. */}
      <div className="-my-[4px] flex min-h-0 scroll-py-[4px] flex-col items-center gap-[4px] self-stretch overflow-y-auto py-[4px] [scrollbar-width:none]">
        {NAV_TOP.map(button)}
      </div>
      <div className="mt-auto flex shrink-0 flex-col items-center gap-[4px]">
        {NAV_BOTTOM.map(button)}
        {foot}
      </div>
    </nav>
  );
}
