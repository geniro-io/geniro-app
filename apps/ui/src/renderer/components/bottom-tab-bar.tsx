import { type AppView, MORE_ITEMS, PHONE_TABS } from './nav-rail';
import { navAnnouncement, NavCount, NavWarning } from './nav-warning';
import { cn } from './ui/utils';

const MORE_VIEWS: ReadonlySet<AppView> = new Set([
  'more',
  ...MORE_ITEMS.map((item) => item.view),
]);

/** The tab a view belongs to: the views More lists are under More. */
export function phoneTabOf(view: AppView): AppView {
  return MORE_VIEWS.has(view) ? 'more' : view;
}

/**
 * The phone's main navigation: five labelled tabs along the bottom edge —
 * Chats, Command, Tasks, Teams and More, which lists the rest. Drawn only
 * below `sm`, where the rail has no room; the shell leaves it out while a
 * thread is open, so the composer has the bottom edge.
 */
export function BottomTabBar({
  view,
  onNavigate,
  className,
  counts = {},
  warnings = {},
}: {
  view: AppView;
  onNavigate: (view: AppView) => void;
  className?: string;
  /** What waits on the user, by destination; More sums the views it lists. */
  counts?: Partial<Record<AppView, number>>;
  warnings?: Partial<Record<AppView, string>>;
}): React.JSX.Element {
  const current = phoneTabOf(view);
  const moreCount = MORE_ITEMS.reduce(
    (sum, item) => sum + (counts[item.view] ?? 0),
    0,
  );
  const moreWarning = MORE_ITEMS.map((item) => warnings[item.view]).find(
    (warning) => warning !== undefined,
  );
  return (
    <nav
      aria-label="Main"
      data-slot="bottom-tab-bar"
      className={cn(
        'flex h-tab-bar shrink-0 items-stretch border-t border-border bg-sidebar sm:hidden',
        className,
      )}>
      {PHONE_TABS.map((item) => {
        const Icon = item.icon;
        const active = current === item.view;
        const count =
          item.view === 'more' ? moreCount : (counts[item.view] ?? 0);
        const warning =
          item.view === 'more' ? moreWarning : warnings[item.view];
        return (
          <button
            key={item.view}
            type="button"
            aria-label={navAnnouncement(item.label, count, warning)}
            title={navAnnouncement(item.label, 0, warning)}
            aria-current={active ? 'page' : undefined}
            onClick={() => onNavigate(item.view)}
            className={cn(
              'relative flex min-w-0 flex-1 flex-col items-center justify-center gap-[3px] text-[10.5px] leading-[13px] font-medium outline-none transition-colors duration-fast ease-standard focus-visible:bg-accent',
              active ? 'text-foreground' : 'text-hint',
            )}>
            <NavWarning marked={warning !== undefined}>
              <Icon
                aria-hidden="true"
                className={cn('size-[22px] shrink-0', active && 'text-primary')}
              />
            </NavWarning>
            <span aria-hidden="true" className="max-w-full truncate px-[2px]">
              {item.shortLabel}
            </span>
            {count > 0 ? (
              <NavCount
                count={count}
                className="top-[3px] right-[calc(50%-22px)]"
              />
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
