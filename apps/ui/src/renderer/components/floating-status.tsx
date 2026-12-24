import { PHONE_TOUCH_BAR_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

/**
 * The place of statuses that come and go under a scrolling page: a line of no
 * height right after the scroller, whose cards float over its end. Nothing on
 * the page moves when one appears; the scroller ends with 80px or more of its
 * own padding, so its last row can always be scrolled clear of a card.
 */
export function FloatingStatus({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="floating-status"
      className="@container relative z-10 h-0 shrink-0">
      <div className="pointer-events-none absolute inset-x-[16px] bottom-[16px] flex flex-col items-center gap-[8px]">
        {children}
      </div>
    </div>
  );
}

/** One status in {@link FloatingStatus}; drawn only while it holds something. */
export function FloatingStatusCard({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="floating-status-card"
      className={cn(
        PHONE_TOUCH_BAR_CLASS,
        'pointer-events-auto max-w-full min-w-0 animate-notice-in rounded-card bg-popover px-[12px] py-[8px] shadow-[0_0_0_1px_var(--border),0_12px_32px_rgb(0_0_0/0.3)] empty:hidden @min-[592px]:max-w-[560px]',
        className,
      )}>
      {children}
    </div>
  );
}
