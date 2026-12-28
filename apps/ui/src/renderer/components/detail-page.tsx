import { useEffect } from 'react';

import {
  FLOATING_STATUS_SCROLLER,
  FloatingStatus,
  FloatingStatusCard,
} from './floating-status';
import { PageHeader } from './page-header';
import { SECTION_HEADER_COLUMN } from './section-header';
import { pushEscapeLayer } from './ui/escape-layers';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';

/**
 * One thing over the whole content of the list it was opened from: its way
 * back, its name and its actions in the header, what it is at the left, its
 * details beside it, under it where the page is narrow. Escape goes back while
 * it is `active`. A phone draws a `SideSheet` with a `phoneBar` instead.
 */
export function DetailPage({
  slot,
  label,
  back,
  backLabel,
  onUp,
  title,
  mark,
  menu,
  headerLead,
  actions,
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
  /** The list it goes back to, by name. */
  back: string;
  /** Where `onClose` goes when a link on another screen opened the page. */
  backLabel?: string;
  /** To the list, while `onClose` goes elsewhere. */
  onUp?: () => void;
  /** What the page is, by name. */
  title: string;
  /** A short fact before the name, such as a task's key. */
  mark?: React.ReactNode;
  /** The page's ⋯, right after its name. */
  menu?: React.ReactNode;
  /** First of all in the header: the button that brings the section's menu back. */
  headerLead?: React.ReactNode;
  actions?: React.ReactNode;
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
      <PageHeader
        lead={headerLead}
        parents={[{ label: back, onPress: onUp ?? onClose }]}
        onBack={onClose}
        backLabel={backLabel}
        titleLead={mark}
        title={title}
        saveState={menu}
        actions={actions}
        column={SECTION_HEADER_COLUMN}
      />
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
