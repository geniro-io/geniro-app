import { ChevronLeft } from 'lucide-react';
import * as React from 'react';

import { Button } from './ui/button';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

/**
 * The scroll pane under a `PageHeader`. Both reserve the same scrollbar
 * gutter, so with classic scrollbars the column under the header stays on the
 * header's left edge; overlay scrollbars reserve nothing.
 */
export const PAGE_BODY_SCROLL =
  'min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]';

/** A page's wide content column: 1120px at most, 16px side padding on a phone. */
export const WIDE_PAGE_COLUMN =
  'mx-auto w-full max-w-[1120px] px-[24px] max-sm:px-[16px]';

/**
 * The sheet's page header: a 46px band with a hairline under it. The title is
 * the page's one heading; breadcrumb parents, a count and a save state sit
 * beside it, and the actions sit at the right. The band spans the page; its
 * row takes `column`, the page's own content column (width and side padding),
 * so the title starts where the page's content does. On a phone the band is
 * the page's 52px title row: a 22px title and no hairline. Given `onBack`,
 * the first parent is a press back to it, and a phone draws a ‹ before the
 * title instead of the parents. Given `phoneSub` as well, a phone draws a
 * detail page's bar: 54px with its hairline, a 15px title over a 12px line.
 * The band is the `page-header` container, so actions can fold their labels
 * by the band's own width when a side panel narrows the page.
 */
export function PageHeader({
  title,
  titleLead,
  titleTail,
  parents = [],
  count,
  saveState,
  actions,
  column,
  onBack,
  phoneSub,
}: {
  title: string;
  /** Drawn just before the title, on its line: a project's colour dot. */
  titleLead?: React.ReactNode;
  /** Drawn just after the title, on its line, only while the whole title fits beside it: a tag such as Sample. */
  titleTail?: React.ReactNode;
  /** Breadcrumb parents drawn before the title, as `Settings › Memory`. */
  parents?: readonly string[];
  /** Null or absent draws nothing; a library's count is null until its first read lands. */
  count?: number | null;
  /** A status beside the title, such as a `SaveState`. */
  saveState?: React.ReactNode;
  actions?: React.ReactNode;
  /** The classes of the page's content column, shared with the column under the header. */
  column: string;
  /** Back to the first parent: its crumb is a press, and a phone draws a ‹. */
  onBack?: () => void;
  /** Given, a phone draws a line under the title: this, then the save state. */
  phoneSub?: React.ReactNode;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  const stacked = phoneSub !== undefined && narrow;
  const heading = (
    <h2
      className={cn(
        'min-w-0 truncate text-foreground',
        stacked
          ? 'text-[15px] font-semibold'
          : 'type-page-header max-sm:type-phone-title',
      )}>
      {title}
    </h2>
  );
  return (
    <header
      className={cn(
        '@container/page-header overflow-hidden border-b border-border [scrollbar-gutter:stable]',
        stacked
          ? 'h-[54px]'
          : 'h-page-header max-sm:h-[52px] max-sm:border-b-0',
      )}>
      <div
        className={cn(
          'flex h-full items-center',
          stacked ? 'gap-[6px]' : 'gap-[10px]',
          column,
        )}>
        {onBack === undefined ? null : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Back to ${parents[0] ?? 'the list'}`}
            className="-ml-[8px] hidden size-touch max-sm:inline-flex"
            onClick={onBack}>
            <ChevronLeft className="size-[20px]" />
          </Button>
        )}
        {parents.map((parent, index) => (
          <React.Fragment key={parent}>
            {index === 0 && onBack !== undefined ? (
              <button
                type="button"
                data-slot="page-header-parent"
                onClick={onBack}
                className="shrink-0 cursor-pointer rounded-sm text-[13px] font-normal whitespace-nowrap text-muted-foreground transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground max-sm:hidden">
                {parent}
              </button>
            ) : (
              <span
                className={cn(
                  'shrink-0 text-[13px] font-normal whitespace-nowrap text-muted-foreground',
                  onBack !== undefined && 'max-sm:hidden',
                )}>
                {parent}
              </span>
            )}
            <span
              aria-hidden="true"
              className={cn(
                'shrink-0 text-hint',
                onBack !== undefined && 'max-sm:hidden',
              )}>
              ›
            </span>
          </React.Fragment>
        ))}
        <div
          className={cn(
            'flex min-w-0 items-center gap-[10px]',
            phoneSub !== undefined &&
              'max-sm:flex-1 max-sm:flex-col max-sm:items-start max-sm:gap-0',
          )}>
          <div className="flex max-w-full min-w-0 items-center gap-[10px]">
            {titleLead}
            {titleTail === undefined || titleTail === null ? (
              heading
            ) : (
              <div
                data-slot="page-header-title-line"
                className="flex h-[28px] min-w-0 flex-wrap content-start items-center gap-x-[10px] overflow-hidden">
                <span className="flex h-[28px] min-w-0 items-center">
                  {heading}
                </span>
                <span className="flex h-[28px] shrink-0 items-center">
                  {titleTail}
                </span>
              </div>
            )}
            {count === null || count === undefined ? null : (
              <span className="shrink-0 text-[13px] font-normal text-hint tabular-nums">
                {count}
              </span>
            )}
            {stacked ? null : saveState}
          </div>
          {stacked ? (
            <span className="flex min-w-0 items-center gap-[4px] truncate text-[12px] text-muted-foreground">
              {phoneSub}
              {saveState}
            </span>
          ) : null}
        </div>
        {actions === undefined ? null : (
          <div className="ml-auto flex shrink-0 items-center gap-[8px]">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
