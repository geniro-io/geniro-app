import { useContext, useLayoutEffect, useRef } from 'react';

import { CountBadge } from './count-badge';
import { navAnnouncement } from './nav-count';
import { type AppView, navItem, sectionOf, sectionPages } from './nav-rail';
import { SectionNavContext } from './section-nav';
import { cn } from './ui/utils';

/**
 * The pages of one section, side by side: tonal tabs in the page's header, on
 * a phone an underlined row under it that shares the width and scrolls
 * sideways only where the words do not fit. A page with something waiting
 * carries its count, on a phone a dot.
 */
export function SectionTabs({
  view,
  className,
}: {
  view: AppView;
  className?: string;
}): React.JSX.Element {
  const { onNavigate, counts, details } = useContext(SectionNavContext);
  const currentRef = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const tab = currentRef.current;
    const strip = tab?.parentElement;
    if (tab && strip) {
      strip.scrollLeft = tab.offsetLeft - strip.clientWidth / 2;
    }
  }, [view]);
  return (
    <nav
      aria-label={`${navItem(sectionOf(view)).label} pages`}
      data-slot="section-tabs"
      className={cn(
        'relative flex min-w-0 gap-[2px] overflow-x-auto [scrollbar-width:none] max-sm:shrink-0 max-sm:gap-0 max-sm:border-b max-sm:border-border max-sm:px-[calc(16px-var(--tab-pad))] max-sm:[--tab-pad:9px] max-sm:max-[379px]:[--tab-pad:5px]',
        className,
      )}>
      {sectionPages(view).map((page) => {
        const current = page.view === view;
        const count = counts[page.view] ?? 0;
        return (
          <button
            key={page.view}
            ref={current ? currentRef : undefined}
            type="button"
            data-section-tab={page.view}
            aria-current={current ? 'page' : undefined}
            aria-label={navAnnouncement(page.label, count, details[page.view])}
            onClick={() => onNavigate(page.view)}
            className={cn(
              'relative flex h-control shrink-0 cursor-pointer items-center gap-[6px] rounded-control px-[9px] text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors duration-fast ease-standard focus-outline-inset is-hover:text-foreground',
              'max-sm:h-touch max-sm:min-w-touch max-sm:justify-center max-sm:rounded-none max-sm:px-[var(--tab-pad)] max-sm:text-[15px]',
              current &&
                'bg-accent text-foreground max-sm:bg-transparent max-sm:after:absolute max-sm:after:inset-x-[var(--tab-pad)] max-sm:after:bottom-0 max-sm:after:h-[2px] max-sm:after:rounded-full max-sm:after:bg-foreground',
            )}>
            {page.label}
            {count > 0 ? (
              <>
                <span aria-hidden="true" className="flex max-sm:hidden">
                  <CountBadge count={count} />
                </span>
                <span
                  aria-hidden="true"
                  data-slot="section-tab-dot"
                  className="size-[7px] shrink-0 rounded-full bg-attention sm:hidden"
                />
              </>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
