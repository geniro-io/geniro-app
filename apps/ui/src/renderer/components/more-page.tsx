import { ChevronRight } from 'lucide-react';

import { navAnnouncement, NavCount } from './nav-count';
import { type AppView, MORE_ITEMS } from './nav-rail';

/**
 * The phone's More page: the views its tabs leave out (`MORE_ITEMS`),
 * one row each.
 */
export function MorePage({
  onNavigate,
  counts = {},
  details = {},
}: {
  onNavigate: (view: AppView) => void;
  /** What waits on the user, by destination. */
  counts?: Partial<Record<AppView, number>>;
  /** What a count is made of, by destination. */
  details?: Partial<Record<AppView, string>>;
}): React.JSX.Element {
  return (
    <div
      data-slot="more-page"
      className="flex h-full min-h-0 flex-col bg-background">
      <header className="flex h-[52px] shrink-0 items-center pr-[10px] pl-[18px]">
        <h1 className="type-phone-title text-foreground">More</h1>
      </header>
      <nav
        aria-label="More"
        className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[12px]">
        {MORE_ITEMS.map((item) => {
          const Icon = item.icon;
          const count = counts[item.view] ?? 0;
          const detail = details[item.view];
          return (
            <button
              key={item.view}
              type="button"
              aria-label={navAnnouncement(item.label, count, detail)}
              onClick={() => onNavigate(item.view)}
              className="flex min-h-[48px] w-full shrink-0 items-center gap-[12px] px-[20px] text-left text-[15.5px] text-foreground transition-colors duration-fast ease-standard hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
              <Icon
                aria-hidden="true"
                className="size-[20px] shrink-0 text-muted-foreground"
              />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {count > 0 ? (
                <NavCount
                  count={count}
                  quiet={item.quiet}
                  className="static"
                />
              ) : null}
              <ChevronRight
                aria-hidden="true"
                className="size-[16px] shrink-0 text-hint"
              />
            </button>
          );
        })}
      </nav>
    </div>
  );
}
