import type { ComponentProps } from 'react';

import { cn } from '../components/ui/utils';

/**
 * The wash on the row a jump landed on — a fill rather than an outline, and net
 * zero in layout (`-my-1 py-1`), so marking a row moves none of its neighbours.
 */
export const JUMP_MARK_CLASS = '-mx-2 -my-1 bg-accent/60 px-2 py-1';

// A box that scrolls vertically resolves a `visible` x axis to `auto`.
export const TRANSCRIPT_SCROLL_CLASS =
  'overflow-x-hidden overflow-y-auto break-words';

const ROW_ATTRIBUTE = 'data-transcript-row';

export const TRANSCRIPT_ROW = `[${ROW_ATTRIBUTE}]`;

export const TRANSCRIPT_BLOCK_ATTRIBUTE = 'data-transcript-block';

export const TRANSCRIPT_BLOCK = `[${TRANSCRIPT_BLOCK_ATTRIBUTE}]`;

/** A flex parent lets message bubbles align themselves, including centered notes. */
export function TranscriptRow({
  className,
  ...props
}: ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      {...props}
      {...{ [ROW_ATTRIBUTE]: '' }}
      className={cn(
        'flex flex-col empty:hidden rounded-md transition-colors duration-500',
        className,
      )}
    />
  );
}
