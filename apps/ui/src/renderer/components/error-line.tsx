import { TriangleAlert } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';

import { HINT_PANEL_CLASS, HoverPopover } from './hover-popover';
import { cn } from './ui/utils';

/** A one-line error, cut with an ellipsis; while it is cut, Details holds the whole message. */
export function ErrorLine({
  text,
  slot,
  className,
}: {
  text: string;
  slot?: string;
  className?: string;
}): React.JSX.Element {
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const span = textRef.current;
    if (span === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const measure = (): void => {
      setCut(span.scrollWidth > span.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(span);
    return () => observer.disconnect();
  }, [text]);
  return (
    <div
      role="alert"
      data-slot={slot}
      className={cn(
        'flex min-w-0 items-center gap-[4px] text-[12.5px] text-destructive',
        className,
      )}>
      <TriangleAlert aria-hidden="true" className="size-[14px] shrink-0" />
      <span ref={textRef} className="min-w-0 truncate">
        {text}
      </span>
      {cut ? (
        <HoverPopover
          slot="error-line-details"
          label={'Details: ' + text}
          panelLabel="Details"
          side="bottom"
          align="end"
          triggerClassName="shrink-0 rounded-sm px-[2px] text-[12px] font-medium text-destructive underline-offset-2 is-hover:underline"
          panelClassName={HINT_PANEL_CLASS}
          trigger="Details">
          <p className="text-[12.5px] leading-[1.5] text-foreground [overflow-wrap:anywhere]">
            {text}
          </p>
        </HoverPopover>
      ) : null}
    </div>
  );
}
