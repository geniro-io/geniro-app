import { useContext, useLayoutEffect, useRef } from 'react';

import { navAnnouncement } from './nav-count';
import { type AppView, navItem, sectionOf, sectionPages } from './nav-rail';
import { SectionNavContext } from './section-nav';
import { cn } from './ui/utils';

/** Each page draws its own header, so the keyboard is handed to the tabs of the page that comes up. */
export function focusTabOnShow(view: AppView): void {
  requestAnimationFrame(() => {
    [...document.querySelectorAll<HTMLElement>(`[data-section-tab="${view}"]`)]
      .find((tab) => tab.checkVisibility?.() !== false)
      ?.focus();
  });
}

/**
 * The pages of one section: an underlined row under the header that scrolls
 * sideways only where the words do not fit. A page with something waiting
 * carries a dot.
 */
export function SectionTabs({ view }: { view: AppView }): React.JSX.Element {
  const {
    onNavigate,
    counts,
    details,
    waits = {},
  } = useContext(SectionNavContext);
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
      className="relative flex min-w-0 shrink-0 overflow-x-auto border-b border-border px-[calc(20px-var(--tab-pad))] [--tab-pad:9px] [scrollbar-width:none] max-sm:px-[calc(16px-var(--tab-pad))] max-[379px]:[--tab-pad:7px]">
      {sectionPages(view).map((page) => {
        const current = page.view === view;
        const count = counts[page.view] ?? 0;
        const waiting = waits[page.view] === true;
        return (
          <button
            key={page.view}
            ref={current ? currentRef : undefined}
            type="button"
            data-section-tab={page.view}
            aria-current={current ? 'page' : undefined}
            aria-label={
              waiting && count === 0
                ? `${page.label}, something here waits for you`
                : navAnnouncement(page.label, count, details[page.view])
            }
            onClick={(event) => {
              onNavigate(page.view);
              if (event.detail === 0) {
                focusTabOnShow(page.view);
              }
            }}
            className={cn(
              'relative flex h-[32px] shrink-0 cursor-pointer items-center justify-center gap-[6px] px-[var(--tab-pad)] text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors duration-fast ease-standard focus-outline-inset is-hover:text-foreground max-sm:h-touch max-sm:min-w-touch max-sm:text-[15px]',
              current &&
                'text-foreground after:absolute after:inset-x-[var(--tab-pad)] after:bottom-0 after:h-[2px] after:rounded-full after:bg-foreground',
            )}>
            {page.label}
            {waiting || count > 0 ? (
              <span
                aria-hidden="true"
                data-slot="section-tab-dot"
                className="size-[7px] shrink-0 rounded-full bg-attention"
              />
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
