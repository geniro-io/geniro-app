import type React from 'react';
import { Suspense, useLayoutEffect } from 'react';

import { LoadingState } from './load-state';
import { type AppView, sectionPages } from './nav-rail';
import { SectionHeader } from './section-header';
import { focusTabOnShow } from './section-tabs';
import { cn } from './ui/utils';

/**
 * The place of one page in the shell. What is around a page, its section's
 * name first of all, stays on screen while the page itself is still being
 * read, and one page being read never blanks another.
 */
export function SectionPage({
  view,
  hidden = false,
  className,
  slot,
  children,
}: {
  view: AppView;
  /** Kept mounted off screen, so a visit finds it as it was left. */
  hidden?: boolean;
  className?: string;
  slot?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot={slot}
      className={cn('min-h-0 flex-1', hidden ? 'hidden' : className)}>
      <Suspense fallback={<PageWait view={view} />}>{children}</Suspense>
    </div>
  );
}

function PageWait({ view }: { view: AppView }): React.JSX.Element {
  useLayoutEffect(
    () => () => {
      if (document.activeElement?.getAttribute('data-section-tab') === view) {
        focusTabOnShow(view);
      }
    },
    [view],
  );
  return sectionPages(view).length < 2 ? (
    <LoadingState>Loading…</LoadingState>
  ) : (
    <div className="flex h-full flex-col">
      <SectionHeader view={view} />
      <LoadingState>Loading…</LoadingState>
    </div>
  );
}
