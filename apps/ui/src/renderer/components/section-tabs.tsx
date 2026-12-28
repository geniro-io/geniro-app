import type { LucideIcon } from 'lucide-react';
import { useContext, useLayoutEffect, useRef } from 'react';

import { CountBadge } from './count-badge';
import { navAnnouncement } from './nav-count';
import { type AppView, navItem, sectionOf, sectionPages } from './nav-rail';
import { PagePartsContext, SectionNavContext } from './section-nav';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

interface SectionTab {
  key: string;
  label: string;
  icon: LucideIcon;
  name: string;
  current: boolean;
  count: number;
  onPress: () => void;
}

/**
 * The pages of one section, side by side: tonal tabs in the page's header, on
 * a phone an underlined row under it that shares the width and scrolls
 * sideways only where the words do not fit. A page with something waiting
 * carries its count, on a phone a dot. A page with parts of its own
 * (`PagePartsContext`) is a tab for each of them on a phone.
 */
export function SectionTabs({
  view,
  className,
}: {
  view: AppView;
  className?: string;
}): React.JSX.Element {
  const { onNavigate, counts, details } = useContext(SectionNavContext);
  const split = useContext(PagePartsContext);
  const phone = useNarrowViewport();
  const tabs = sectionPages(view).flatMap((page): SectionTab[] => {
    const count = counts[page.view] ?? 0;
    return phone && split?.view === page.view
      ? split.parts.map((part) => ({
          key: `${page.view}:${part.id}`,
          label: part.label,
          icon: part.icon,
          name: part.waits
            ? `${part.label}, something here waits for you`
            : part.label,
          current: page.view === view && part.id === split.current,
          count: Number(part.waits),
          onPress: () => split.onSelect(part.id),
        }))
      : [
          {
            key: page.view,
            label: page.label,
            icon: page.icon,
            name: navAnnouncement(page.label, count, details[page.view]),
            current: page.view === view,
            count,
            onPress: () => onNavigate(page.view),
          },
        ];
  });
  const currentKey = tabs.find((tab) => tab.current)?.key;
  const currentRef = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const tab = currentRef.current;
    const strip = tab?.parentElement;
    if (tab && strip) {
      strip.scrollLeft = tab.offsetLeft - strip.clientWidth / 2;
    }
  }, [currentKey]);
  return (
    <nav
      aria-label={`${navItem(sectionOf(view)).label} pages`}
      data-slot="section-tabs"
      className={cn(
        'relative flex min-w-0 gap-[2px] overflow-x-auto [scrollbar-width:none] max-sm:shrink-0 max-sm:gap-0 max-sm:border-b max-sm:border-border max-sm:px-[calc(16px-var(--tab-pad))] max-sm:[--tab-pad:9px] max-sm:max-[379px]:[--tab-pad:5px]',
        className,
      )}>
      {tabs.map(({ key, label, icon, name, current, count, onPress }) => {
        const Icon = icon;
        return (
          <button
            key={key}
            ref={current ? currentRef : undefined}
            type="button"
            data-section-tab={key}
            aria-current={current ? 'page' : undefined}
            aria-label={name}
            onClick={onPress}
            className={cn(
              'relative flex h-control shrink-0 cursor-pointer items-center gap-[6px] rounded-control px-[9px] text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors duration-fast ease-standard focus-outline-inset is-hover:text-foreground',
              'max-sm:h-touch max-sm:min-w-touch max-sm:justify-center max-sm:rounded-none max-sm:px-[var(--tab-pad)] max-sm:text-[15px]',
              current &&
                'bg-accent text-foreground max-sm:bg-transparent max-sm:after:absolute max-sm:after:inset-x-[var(--tab-pad)] max-sm:after:bottom-0 max-sm:after:h-[2px] max-sm:after:rounded-full max-sm:after:bg-foreground',
            )}>
            <Icon
              aria-hidden="true"
              className="size-[14px] shrink-0 max-sm:size-[16px] sm:@max-[500px]/page-header:hidden"
            />
            {label}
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
