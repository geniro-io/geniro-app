import { ChevronLeft } from 'lucide-react';
import { useEffect } from 'react';

import {
  FLOATING_STATUS_SCROLLER,
  FloatingStatus,
  FloatingStatusCard,
} from './floating-status';
import { Button } from './ui/button';
import { pushEscapeLayer } from './ui/escape-layers';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';

/**
 * One thing over the whole content of the list it was opened from: its way
 * back and its actions in the header, what it is at the left, its details
 * beside it, under it where the page is narrow. Escape goes back while it is
 * `active`. A phone draws a `SideSheet` with a `phoneBar` instead.
 */
export function DetailPage({
  slot,
  label,
  back,
  backLabel,
  onUp,
  mark,
  actions,
  header,
  lead,
  side,
  status,
  active = true,
  pageRef,
  onClose,
  children,
}: {
  /** The page's data-slot. */
  slot: string;
  /** The accessible name. */
  label: string;
  /** The list it goes back to, by name; a page with a `header` of its own draws its way back itself. */
  back?: string;
  /** Where `onClose` goes when a link on another screen opened the page. */
  backLabel?: string;
  /** To the list, while `onClose` goes elsewhere. */
  onUp?: () => void;
  /** A short fact after the way back, such as a task's key. */
  mark?: React.ReactNode;
  actions?: React.ReactNode;
  /** The whole header, in place of `back`, `mark` and `actions`. */
  header?: React.ReactNode;
  /** The page's one main button: over its details, and over the content where the page is narrow. */
  lead?: React.ReactNode;
  side: React.ReactNode;
  /** A status floated over the page's end, so that nothing moves. */
  status?: React.ReactNode;
  /** The page is on screen: a hidden one answers no Escape. */
  active?: boolean;
  pageRef?: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const close = useLatestCallback(onClose, []);
  useEffect(
    () => (active ? pushEscapeLayer({ close }) : undefined),
    [active, close],
  );
  return (
    <section
      data-slot={slot}
      aria-label={label}
      className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-page-header shrink-0 items-center gap-[6px] border-b border-border pr-[14px] pl-[16px]">
        {header ?? (
          <>
            <Button
              variant="ghost"
              size="bar"
              className="-mr-[2px] -ml-[7px]"
              aria-label={`Back to ${backLabel ?? back}`}
              onClick={onClose}>
              <ChevronLeft className="size-[16px]" aria-hidden />
            </Button>
            <button
              type="button"
              onClick={backLabel === undefined ? onClose : (onUp ?? onClose)}
              className="min-w-0 cursor-pointer truncate rounded-sm text-[13px] text-muted-foreground transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground">
              {back}
            </button>
            {mark}
            <span className="ml-auto flex shrink-0 items-center gap-[6px]">
              {actions}
            </span>
          </>
        )}
      </header>
      <div
        className={cn(
          '@container/detail min-h-0 flex-1 overflow-y-auto',
          FLOATING_STATUS_SCROLLER,
        )}>
        {lead === undefined ? (
          <div
            ref={pageRef}
            className="mx-auto grid max-w-[1120px] grid-cols-[minmax(0,1fr)_320px] gap-[32px] px-[28px] pt-[22px] pb-[max(80px,var(--floating-status-room,0px))] @max-[760px]/detail:grid-cols-[minmax(0,1fr)] @max-[760px]/detail:gap-[20px] @max-[760px]/detail:px-[20px]">
            <div className="flex min-w-0 flex-col gap-[22px]">{children}</div>
            <div className="flex min-w-0 flex-col gap-[16px]">{side}</div>
          </div>
        ) : (
          <div
            ref={pageRef}
            className="mx-auto grid max-w-[1080px] grid-cols-[minmax(0,1fr)_264px] grid-rows-[auto_1fr] content-start gap-x-[48px] gap-y-[24px] px-[32px] pt-[28px] pb-[max(80px,var(--floating-status-room,0px))] @max-[700px]/detail:grid-cols-[minmax(0,1fr)] @max-[700px]/detail:grid-rows-none @max-[700px]/detail:px-[20px]">
            <div
              data-slot="detail-lead"
              className="col-start-2 row-start-1 flex min-w-0 items-start @max-[700px]/detail:col-start-1">
              {lead}
            </div>
            <div className="col-start-1 row-span-2 row-start-1 flex min-w-0 flex-col gap-[22px] @max-[700px]/detail:row-span-1 @max-[700px]/detail:row-start-2">
              {children}
            </div>
            <div className="col-start-2 row-start-2 min-w-0 @max-[700px]/detail:col-start-1 @max-[700px]/detail:row-start-3 @max-[700px]/detail:border-t @max-[700px]/detail:border-border @max-[700px]/detail:pt-[20px]">
              {side}
            </div>
          </div>
        )}
      </div>
      <FloatingStatus>
        <FloatingStatusCard>{status}</FloatingStatusCard>
      </FloatingStatus>
    </section>
  );
}
