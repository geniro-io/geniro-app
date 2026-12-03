import type React from 'react';

import { cn } from './ui/utils';

/**
 * A failure's own words in a mono box that wraps inside it: the reason a start
 * failed, the message and stack of a crashed screen. Neutral rather than
 * tinted: the heading above it carries the failure, and the words stay as
 * readable as the rest of the page. A long text scrolls inside the box.
 */
export function ErrorDetails({
  text,
  className,
}: {
  text: string;
  className?: string;
}): React.JSX.Element {
  return (
    <pre
      data-slot="error-details"
      className={cn(
        'max-h-48 min-w-0 overflow-auto rounded-lg bg-card px-[12px] py-[10px] text-left font-mono text-[12px] leading-[1.5] text-muted-foreground break-words whitespace-pre-wrap',
        className,
      )}>
      {text}
    </pre>
  );
}
