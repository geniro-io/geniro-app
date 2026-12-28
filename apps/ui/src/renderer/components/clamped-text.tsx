import { cva } from 'class-variance-authority';
import { useLayoutEffect, useRef, useState } from 'react';

import { watchClampedBody } from './clamp-overflow';
import { FoldChevron } from './ui/fold-chevron';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

const withoutEmptyLines = (text: string): string =>
  text.replace(/\n(?:[ \t]*\n)+/g, '\n');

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
 * Text held to a few lines, with a › Show more / ⌄ Show less toggle that
 * appears only when the text is cut, pressed 44px tall on a phone. Given `onOpen`, the toggle opens the whole text
 * elsewhere instead of unfolding it in place. Cut text drops its empty lines,
 * so the … always ends a line with words. Given `expanded`, whether it is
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
  cut = false,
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
  /** `text` is only the start of the whole, so the toggle is offered even when it fits. */
  cut?: boolean;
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
  /** The text whose empty lines were dropped to fit more of it, and the width that asked for it. */
  const [tight, setTight] = useState<{ text: string; width: number } | null>(
    null,
  );
  const squeezed = tight?.text === text && !expanded;

  useLayoutEffect(() => {
    if (expanded) {
      return;
    }
    const body = bodyRef.current;
    if (body === null) {
      return;
    }
    return watchClampedBody(body, (isCut) => {
      const width = body.clientWidth;
      setOverflowing(isCut);
      if (isCut && !squeezed && withoutEmptyLines(text) !== text) {
        setTight({ text, width });
      } else if (!isCut && squeezed && tight.width !== width) {
        setTight(null);
      }
    });
  }, [expanded, text, squeezed, tight]);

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
        {squeezed ? withoutEmptyLines(text) : text}
      </p>
      {overflowing || cut || expanded || actions !== undefined ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {overflowing || cut || expanded ? (
            <button
              type="button"
              aria-expanded={onOpen === undefined ? expanded : undefined}
              onClick={onOpen ?? toggle}
              className={cn(
                'self-start rounded-md text-xs font-medium text-muted-foreground hover:text-foreground max-sm:text-[13px] max-sm:inline-flex max-sm:items-center max-sm:gap-[3px]',
                PHONE_TOUCH_REACH_CLASS,
                toggleClassName,
              )}>
              {onOpen !== undefined ? (
                openLabel
              ) : toggleLabel !== undefined ? (
                toggleLabel(expanded)
              ) : (
                <>
                  <FoldChevron
                    open={expanded}
                    className="size-[12px] sm:hidden"
                  />
                  {expanded ? 'Show less' : 'Show more'}
                </>
              )}
            </button>
          ) : null}
          {actions}
        </div>
      ) : null}
    </div>
  );
}
