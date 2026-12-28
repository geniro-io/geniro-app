import { CountBadge } from './count-badge';
import { navAnnouncement } from './nav-count';
import {
  type AppView,
  type NavCounts,
  type NavDetails,
  navItem,
  sectionOf,
  sectionPages,
} from './nav-rail';
import {
  menuColumnOf,
  passColumnFocus,
  SideColumnToggle,
} from './side-column';
import { cn } from './ui/utils';

/**
 * The menu of one section beside the rail: its pages, one a row. The shell
 * draws it once for the whole section, so it stays as it is while the page
 * changes. A press shows a page's list, whatever that page had open.
 */
export function SectionColumn({
  view,
  counts = {},
  details = {},
  onOpenPage,
  onHide,
}: {
  view: AppView;
  counts?: NavCounts;
  details?: NavDetails;
  onOpenPage: (view: AppView) => void;
  onHide: () => void;
}): React.JSX.Element | null {
  const column = menuColumnOf(view);
  if (column === null) {
    return null;
  }
  return (
    <nav
      aria-label={`${navItem(sectionOf(view)).label} pages`}
      data-slot="section-column"
      className="flex w-[184px] shrink-0 flex-col overflow-hidden border-r border-border bg-sidebar">
      <header className="flex h-page-header shrink-0 items-center justify-end pr-[8px] pl-[16px]">
        <SideColumnToggle
          column={column}
          hidden={false}
          onChange={() => {
            passColumnFocus(column);
            onHide();
          }}
        />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-[2px] overflow-y-auto px-[8px] py-[2px]">
        {sectionPages(view).map((page) => {
          const Icon = page.pageIcon ?? page.icon;
          const current = page.view === view;
          const count = counts[page.view] ?? 0;
          return (
            <button
              key={page.view}
              type="button"
              data-section-page={page.view}
              aria-current={current ? 'page' : undefined}
              aria-label={navAnnouncement(
                page.label,
                count,
                details[page.view],
              )}
              onClick={() => onOpenPage(page.view)}
              className={cn(
                'flex h-[30px] shrink-0 cursor-pointer items-center gap-[9px] rounded-control px-[8px] text-left text-[13px] transition-colors duration-fast ease-standard focus-outline',
                current
                  ? 'bg-accent font-medium text-foreground'
                  : 'text-muted-foreground is-hover:bg-card',
              )}>
              <Icon
                aria-hidden="true"
                className={cn(
                  'size-[16px] shrink-0',
                  current ? 'text-foreground' : 'text-hint',
                )}
              />
              <span className="min-w-0 flex-1 truncate">{page.label}</span>
              {count > 0 ? (
                <span
                  data-slot="section-page-count"
                  title={details[page.view]}
                  className="flex shrink-0">
                  <CountBadge count={count} />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
