import * as React from 'react';

import { cn } from './ui/utils';

/**
 * The scroll pane under a `PageHeader`. Both reserve the same scrollbar
 * gutter, so with classic scrollbars the column under the header stays on the
 * header's left edge; overlay scrollbars reserve nothing.
 */
export const PAGE_BODY_SCROLL =
  'min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]';

/**
 * The sheet's page header: a 46px band with a hairline under it. The title is
 * the page's one heading; breadcrumb parents, a count and a save state sit
 * beside it, and the actions sit at the right. The band spans the page; its
 * row takes `column`, the page's own content column (width and side padding),
 * so the title starts where the page's content does. On a phone the band is
 * the page's 52px title row: a 22px title and no hairline.
 */
export function PageHeader({
  title,
  parents = [],
  count,
  saveState,
  actions,
  column,
}: {
  title: string;
  /** Breadcrumb parents drawn before the title, as `Settings › Memory`. */
  parents?: readonly string[];
  /** Null or absent draws nothing; a library's count is null until its first read lands. */
  count?: number | null;
  /** A status beside the title, such as a `SaveState`. */
  saveState?: React.ReactNode;
  actions?: React.ReactNode;
  /** The classes of the page's content column, shared with the column under the header. */
  column: string;
}): React.JSX.Element {
  return (
    <header className="h-page-header overflow-hidden border-b border-border [scrollbar-gutter:stable] max-sm:h-[52px] max-sm:border-b-0">
      <div className={cn('flex h-full items-center gap-[10px]', column)}>
        {parents.map((parent) => (
          <React.Fragment key={parent}>
            <span className="shrink-0 whitespace-nowrap text-sm font-normal text-muted-foreground">
              {parent}
            </span>
            <span aria-hidden="true" className="shrink-0 text-hint">
              ›
            </span>
          </React.Fragment>
        ))}
        <h2 className="type-page-header min-w-0 truncate text-foreground max-sm:type-phone-title">
          {title}
        </h2>
        {count === null || count === undefined ? null : (
          <span className="shrink-0 text-sm font-normal text-hint tabular-nums">
            {count}
          </span>
        )}
        {saveState}
        {actions === undefined ? null : (
          <div className="ml-auto flex shrink-0 items-center gap-[8px]">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
