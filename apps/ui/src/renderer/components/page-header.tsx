import { ChevronLeft } from 'lucide-react';
import * as React from 'react';

import type { WayBack } from './came-from';
import { Button } from './ui/button';
import { TitleLine } from './ui/title-line';
import {
  PHONE_TOUCH_BAR_CLASS,
  PHONE_TOUCH_SUBLINE_CLASS,
} from './ui/touch-reach';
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

/** A breadcrumb parent: its name, or its name with the press that goes there. */
export type PageHeaderParent = string | { label: string; onPress: () => void };

const labelOfParent = (parent: PageHeaderParent): string =>
  typeof parent === 'string' ? parent : parent.label;

/** A header's ‹, saying where it goes. */
export function HeaderBack({
  label,
  className,
  onPress,
}: {
  label: string;
  className?: string;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="bar"
      aria-label={`Back to ${label}`}
      className={className}
      onClick={onPress}>
      <ChevronLeft className="size-[16px] max-sm:size-[20px]" />
    </Button>
  );
}

/**
 * The sheet's page header: a 46px band with a hairline under it. The title is
 * the page's one heading; breadcrumb parents, a count and a save state sit
 * beside it, and the actions sit at the right. When the row is short the names
 * give way first, then the save state's words; its button and the actions never. The band spans the page; its
 * row takes `column`, the page's own content column (width and side padding),
 * so the title starts where the page's content does. On a phone the band is
 * the page's 52px title row: a 22px title and no hairline. Given `onBack`,
 * the first parent is a press back to it, a ‹ before the parents goes one level
 * up, and a phone draws the ‹ before the title instead of the parents. Given `phoneSub` as well, a phone draws a
 * detail page's bar: 60px with its hairline, a 17px title over a 13px line
 * that starts under the title's text. The ‹ and the actions centre on the
 * title's line; on a phone each action is a 44px tile or 44px tall. The band is the `page-header` container, so actions can fold
 * their labels by the band's own width when a side panel narrows the page.
 */
export function PageHeader({
  title,
  lead,
  titleLead,
  titleTail,
  edgeLead,
  parents = [],
  count,
  saveState,
  actions,
  actionsGiveWay = false,
  column,
  onBack,
  cameFrom = null,
  phoneSub,
  wrapTitle = false,
}: {
  title: string;
  /** First of all, at the band's own left edge: the button that brings a section's menu back. What draws nothing takes no room. */
  lead?: React.ReactNode;
  /** Drawn just before the title, on its line: a project's colour dot. */
  titleLead?: React.ReactNode;
  /** Drawn just after the title, on its line, only while the whole title fits beside it: a tag such as Sample. */
  titleTail?: React.ReactNode;
  /** A button at the header's own left edge, outside the column: the one that shows a hidden left column. */
  edgeLead?: React.ReactNode;
  /** Breadcrumb parents drawn before the title, as `Settings › Memory`. */
  parents?: readonly PageHeaderParent[];
  /** Null or absent draws nothing; a library's count is null until its first read lands. */
  count?: number | null;
  /** A status beside the title, such as a `SaveState`. */
  saveState?: React.ReactNode;
  actions?: React.ReactNode;
  /** The actions shrink when the row is short, each as far as it can, and the title stays whole. */
  actionsGiveWay?: boolean;
  /** The classes of the page's content column, shared with the column under the header. */
  column: string;
  /** Back to the nearest parent, drawn as a ‹; a lone or first parent given by name alone is this press too. */
  onBack?: () => void;
  /** The page a link was pressed on, where onBack goes; the path names it in place of the parents. */
  cameFrom?: Pick<WayBack, 'label' | 'page'> | null;
  /** Given, a phone draws a line under the title: this, then the save state. */
  phoneSub?: React.ReactNode;
  /** With `phoneSub`, a phone shows a long title whole on lines of its own, the band growing with it. */
  wrapTitle?: boolean;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  const path: readonly PageHeaderParent[] =
    cameFrom === null || onBack === undefined
      ? parents
      : [{ label: cameFrom.page, onPress: onBack }];
  const pathGivesWay =
    actionsGiveWay && cameFrom !== null && '@max-[800px]/page-header:hidden';
  const stacked = phoneSub !== undefined && narrow;
  const wraps = stacked && wrapTitle;
  const hasLead = titleLead !== undefined && titleLead !== null;
  const lineHeight = stacked ? 'h-[22px]' : 'h-[28px]';
  const heading = (
    <h2
      className={cn(
        actionsGiveWay ? 'shrink-0' : 'min-w-[24px] shrink-[9999]',
        'text-foreground',
        wraps ? 'wrap-anywhere' : 'truncate',
        stacked
          ? 'text-[17px] leading-[22px] font-semibold'
          : 'type-page-header max-sm:type-phone-title',
      )}>
      {title}
    </h2>
  );
  const titleView =
    titleTail === undefined || titleTail === null ? (
      heading
    ) : (
      <div
        data-slot="page-header-title-line"
        className={cn(
          'flex min-w-0 shrink-[9999] flex-wrap content-start items-center gap-x-[10px]',
          !wraps && ['overflow-hidden', lineHeight],
        )}>
        <span className={cn('flex min-w-0 items-center', !wraps && lineHeight)}>
          {heading}
        </span>
        <span className={cn('flex shrink-0 items-center', lineHeight)}>
          {titleTail}
        </span>
      </div>
    );
  const countView =
    count === null || count === undefined ? null : (
      <span className="shrink-0 text-[13px] font-normal text-hint tabular-nums">
        {count}
      </span>
    );
  const backButton =
    onBack === undefined ? null : (
      <HeaderBack
        label={
          cameFrom?.label ??
          (parents.length === 0
            ? 'the list'
            : labelOfParent(parents[parents.length - 1]!))
        }
        className={cn(
          '-mr-[6px] ml-[var(--back-inset,-7px)] max-sm:mr-0',
          stacked ? 'max-sm:-ml-[12px]' : 'max-sm:-ml-[8px]',
        )}
        onPress={onBack}
      />
    );
  const backSlot =
    backButton === null || !stacked ? (
      backButton
    ) : (
      <TitleLine>{backButton}</TitleLine>
    );
  const actionsSlot =
    actions === undefined ? null : stacked ? (
      <TitleLine className={cn('ml-auto gap-[8px]', PHONE_TOUCH_BAR_CLASS)}>
        {actions}
      </TitleLine>
    ) : (
      <div
        className={cn(
          'ml-auto flex items-center gap-[8px] sm:@max-[500px]/page-header:gap-[2px] max-sm:gap-[4px]',
          actionsGiveWay ? 'min-w-0 shrink' : 'shrink-0',
          PHONE_TOUCH_BAR_CLASS,
        )}>
        {actions}
      </div>
    );
  const titleBlock = stacked ? (
    <div
      className={cn(
        'grid min-w-0 flex-1 gap-x-[8px]',
        hasLead
          ? 'grid-cols-[auto_minmax(0,1fr)]'
          : 'grid-cols-[minmax(0,1fr)]',
      )}>
      {hasLead ? (
        <span className="row-start-1 col-start-1 flex h-[22px] items-center">
          {titleLead}
        </span>
      ) : null}
      <div
        className={cn(
          'row-start-1 flex min-w-0 items-center gap-[10px]',
          wraps ? 'min-h-[22px]' : 'h-[22px]',
          hasLead && 'col-start-2',
        )}>
        {titleView}
        {countView}
      </div>
      <span
        className={cn(
          'row-start-2 -mt-px flex min-w-0 items-center gap-[4px] overflow-x-clip text-ellipsis whitespace-nowrap text-[13px] leading-[19px] text-muted-foreground',
          PHONE_TOUCH_SUBLINE_CLASS,
          hasLead && 'col-start-2',
        )}>
        {phoneSub}
        {saveState}
      </span>
    </div>
  ) : (
    <div
      className={cn(
        'flex items-center gap-[10px]',
        actionsGiveWay ? 'shrink-0' : 'min-w-0',
      )}>
      <div className="flex max-w-full min-w-0 items-center gap-[10px]">
        {titleLead}
        {titleView}
        {countView}
        {saveState}
      </div>
    </div>
  );
  return (
    <header
      className={cn(
        '@container/page-header relative overflow-hidden border-b border-border [scrollbar-gutter:stable]',
        wraps
          ? 'min-h-[60px] shrink-0'
          : stacked
            ? 'h-[60px]'
            : 'h-page-header max-sm:h-[52px] max-sm:border-b-0',
        lead !== undefined && 'flex',
      )}>
      {lead === undefined ? null : (
        <span
          data-slot="page-header-lead"
          className="flex h-full shrink-0 items-center pr-[6px] pl-[8px] empty:hidden">
          {lead}
        </span>
      )}
      <div
        className={cn(
          'flex h-full min-w-0',
          stacked
            ? 'items-start gap-[8px] pt-[13px]'
            : 'items-center gap-[10px]',
          wraps && 'pb-[6px]',
          column,
          lead !== undefined &&
            'flex-1 [[data-slot=page-header-lead]:not(:empty)+&]:pl-0 [[data-slot=page-header-lead]:not(:empty)+&]:[--back-inset:0px]',
        )}>
        {edgeLead ? (
          <span className="absolute top-[9px] left-[8px]">{edgeLead}</span>
        ) : null}
        {backSlot}
        {path.map((parent, index) => {
          const label = labelOfParent(parent);
          const press =
            typeof parent !== 'string'
              ? parent.onPress
              : index === 0
                ? onBack
                : undefined;
          return (
            <React.Fragment key={label}>
              {press !== undefined ? (
                <button
                  type="button"
                  data-slot="page-header-parent"
                  onClick={press}
                  className={cn(
                    'cursor-pointer rounded-sm text-[13px] font-normal whitespace-nowrap text-muted-foreground transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground max-sm:hidden',
                    index === 0
                      ? 'shrink-0'
                      : 'min-w-[48px] shrink-[9999] truncate',
                    pathGivesWay,
                  )}>
                  {label}
                </button>
              ) : (
                <span
                  className={cn(
                    'shrink-0 text-[13px] font-normal whitespace-nowrap text-muted-foreground',
                    onBack !== undefined && 'max-sm:hidden',
                  )}>
                  {label}
                </span>
              )}
              <span
                aria-hidden="true"
                className={cn(
                  'shrink-0 text-hint',
                  onBack !== undefined && 'max-sm:hidden',
                  pathGivesWay,
                )}>
                ›
              </span>
            </React.Fragment>
          );
        })}
        {titleBlock}
        {actionsSlot}
      </div>
    </header>
  );
}
