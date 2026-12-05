import { cva } from 'class-variance-authority';
import { useLayoutEffect, useRef, useState } from 'react';

import { cn } from './ui/utils';

const clampedVariants = cva('m-0 whitespace-pre-wrap break-words', {
  variants: {
    clamp: {
      2: 'line-clamp-2',
      3: 'line-clamp-3',
      4: 'line-clamp-4',
      10: 'line-clamp-10',
      none: '',
    },
  },
});

/**
 * The height the whole text takes. A box clamped to its lines reports only
 * those lines as its scroll height, so the clamp is lifted for the reading and
 * put back before anything paints.
 */
function wholeTextHeight(body: HTMLElement): number {
  const saved = {
    display: body.style.display,
    clamp: body.style.webkitLineClamp,
    overflow: body.style.overflow,
  };
  body.style.display = 'block';
  body.style.webkitLineClamp = 'unset';
  body.style.overflow = 'visible';
  const height = body.scrollHeight;
  body.style.display = saved.display;
  body.style.webkitLineClamp = saved.clamp;
  body.style.overflow = saved.overflow;
  return height;
}

/**
 * Text held to a few lines, with a Show more / Show less toggle that appears
 * only when the text is cut. Given `onOpen`, the toggle opens the whole text
 * elsewhere instead of unfolding it in place. Given `expanded`, whether it is
 * unfolded is the caller's, told through `onExpandedChange`.
 */
export function ClampedText({
  text,
  lines,
  slot,
  className,
  toggleClassName,
  onOpen,
  openLabel = 'Open full text',
  actions,
  lead,
  expanded: expandedByCaller,
  onExpandedChange,
  toggleLabel,
  title,
}: {
  text: string;
  lines: 2 | 3 | 4 | 10;
  slot: string;
  className?: string;
  /** The tooltip of the text itself. */
  title?: string;
  toggleClassName?: string;
  onOpen?: () => void;
  openLabel?: React.ReactNode;
  /** Controls drawn beside the toggle, shown whether or not the text is cut. */
  actions?: React.ReactNode;
  /** Drawn inline before the text, inside the same clamped paragraph. */
  lead?: React.ReactNode;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /** What the in-place toggle says, unfolded or not; Show more / Show less without it. */
  toggleLabel?: (expanded: boolean) => React.ReactNode;
}): React.JSX.Element {
  const bodyRef = useRef<HTMLParagraphElement | null>(null);
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = expandedByCaller ?? ownExpanded;
  const toggle = (): void => {
    if (onExpandedChange === undefined) {
      setOwnExpanded(!expanded);
    } else {
      onExpandedChange(!expanded);
    }
  };
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    if (expanded) {
      return;
    }
    const measure = (): void => {
      const body = bodyRef.current;
      if (body !== null) {
        setOverflowing(wholeTextHeight(body) > body.clientHeight);
      }
    };
    measure();
    const body = bodyRef.current;
    if (body === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    return () => observer.disconnect();
  }, [expanded, text]);

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p
        ref={bodyRef}
        data-slot={slot}
        title={title}
        className={cn(
          clampedVariants({ clamp: expanded ? 'none' : lines }),
          className,
        )}>
        {lead}
        {text}
      </p>
      {overflowing || expanded || actions !== undefined ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {overflowing || expanded ? (
            <button
              type="button"
              aria-expanded={onOpen === undefined ? expanded : undefined}
              onClick={onOpen ?? toggle}
              className={cn(
                'self-start rounded-md text-xs font-medium text-muted-foreground hover:text-foreground',
                toggleClassName,
              )}>
              {onOpen !== undefined
                ? openLabel
                : toggleLabel !== undefined
                  ? toggleLabel(expanded)
                  : expanded
                    ? 'Show less'
                    : 'Show more'}
            </button>
          ) : null}
          {actions}
        </div>
      ) : null}
    </div>
  );
}
