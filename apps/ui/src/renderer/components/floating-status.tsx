import { useLayoutEffect, useRef } from 'react';

import { PHONE_TOUCH_BAR_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

/** How much of a scroller's end the cards over it cover, set on that scroller. */
const STATUS_ROOM = '--floating-status-room';

/** For the scroller right before a {@link FloatingStatus}: focus moved by a key stops above the cards. */
export const FLOATING_STATUS_SCROLLER =
  'scroll-pb-[var(--floating-status-room,0px)]';

const CARD_INSET = 16;
const FOCUS_GAP = 8;

/** Scrolls the focused control out from under the cards; one focused by a press stays where it was pressed. */
function uncoverFocus(scroller: HTMLElement, cards: HTMLElement): void {
  const focused = document.activeElement;
  if (
    focused === null ||
    focused === scroller ||
    !scroller.contains(focused) ||
    !focused.matches(':focus-visible')
  ) {
    return;
  }
  const box = focused.getBoundingClientRect();
  const cover = cards.getBoundingClientRect();
  if (box.bottom > cover.top - FOCUS_GAP && box.top < cover.bottom) {
    focused.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

/**
 * The place of statuses that come and go under a scrolling page: a line of no
 * height right after the scroller, whose cards float over its end. Nothing on
 * the page moves when one appears, unless it would cover the focused control.
 * The scroller takes {@link FLOATING_STATUS_SCROLLER} and ends with padding of
 * `max(80px, var(--floating-status-room))` or more, so its last row can always
 * be scrolled clear of the cards.
 */
export function FloatingStatus({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const line = useRef<HTMLDivElement | null>(null);
  const cards = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const scroller = line.current?.previousElementSibling;
    const stack = cards.current;
    if (
      !(scroller instanceof HTMLElement) ||
      stack === null ||
      typeof ResizeObserver === 'undefined'
    ) {
      return;
    }
    let covered = 0;
    const observer = new ResizeObserver(() => {
      const height = stack.offsetHeight;
      if (height === 0) {
        scroller.style.removeProperty(STATUS_ROOM);
      } else {
        scroller.style.setProperty(
          STATUS_ROOM,
          `${height + CARD_INSET + FOCUS_GAP}px`,
        );
      }
      if (height > covered) {
        uncoverFocus(scroller, stack);
      }
      covered = height;
    });
    observer.observe(stack);
    return () => {
      observer.disconnect();
      scroller.style.removeProperty(STATUS_ROOM);
    };
  }, []);

  return (
    <div
      ref={line}
      data-slot="floating-status"
      className="@container relative z-10 h-0 shrink-0">
      <div
        ref={cards}
        className="pointer-events-none absolute inset-x-[16px] bottom-[16px] flex flex-col items-center gap-[8px] [:has(>[data-slot=create-pill])>*>&]:bottom-[76px]">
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
