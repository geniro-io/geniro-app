import { ChevronLeft } from 'lucide-react';
import { useEffect } from 'react';

import {
  FLOATING_STATUS_SCROLLER,
  FloatingStatus,
  FloatingStatusCard,
} from './floating-status';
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
  mark,
  actions,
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
  /** The list it goes back to, by name. */
  back: string;
  /** A short fact after the way back, such as a task's key. */
  mark?: React.ReactNode;
  actions?: React.ReactNode;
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
        <button
          type="button"
          onClick={onClose}
          className="-ml-[4px] flex min-w-0 shrink cursor-pointer items-center gap-[6px] rounded-md px-[4px] text-[13px] text-muted-foreground focus-outline is-hover:text-foreground">
          <ChevronLeft className="size-[14px] shrink-0" aria-hidden />
          <span className="min-w-0 truncate">{back}</span>
        </button>
        {mark}
        <span className="ml-auto flex shrink-0 items-center gap-[6px]">
          {actions}
        </span>
      </header>
      <div
        className={cn(
          '@container/detail min-h-0 flex-1 overflow-y-auto',
          FLOATING_STATUS_SCROLLER,
        )}>
        <div
          ref={pageRef}
          className="mx-auto grid max-w-[1120px] grid-cols-[minmax(0,1fr)_320px] gap-[32px] px-[28px] pt-[22px] pb-[max(80px,var(--floating-status-room,0px))] @max-[760px]/detail:grid-cols-[minmax(0,1fr)] @max-[760px]/detail:gap-[20px] @max-[760px]/detail:px-[20px]">
          <div className="flex min-w-0 flex-col gap-[22px]">{children}</div>
          <div className="flex min-w-0 flex-col gap-[16px]">{side}</div>
        </div>
      </div>
      <FloatingStatus>
        <FloatingStatusCard>{status}</FloatingStatusCard>
      </FloatingStatus>
    </section>
  );
}
