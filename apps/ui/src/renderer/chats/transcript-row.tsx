import type { ComponentProps } from 'react';

import { cssZoomOf } from '../components/ui/css-zoom';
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

/**
 * Lets the browser skip laying out the rows under `root` that are off screen,
 * each held at the height it has now, until the returned undo runs: a width
 * dragged over a long thread then reflows only what is on screen.
 */
export function skipOffscreenRows(root: HTMLElement): () => void {
  const view = root.getBoundingClientRect();
  const margin = view.height;
  // Only rows holding no other row: a skipped row that holds rows takes its
  // children's sizes with it, and the thread collapses under the reader. A
  // skipped row lays out nothing inside it, so a flex column would shrink it
  // to nothing: it keeps its height only while it may not shrink.
  const rows = Array.from(
    root.querySelectorAll<HTMLElement>(`[${ROW_ATTRIBUTE}]`),
  ).filter((row) => row.querySelector(`[${ROW_ATTRIBUTE}]`) === null);
  const boxes = rows.map((row) => row.getBoundingClientRect());
  // Unrounded: a rounded height drifts the reader by every held row's rounding.
  const zoom = cssZoomOf(root);
  const heights = boxes.map((box) => box.height / zoom);
  const held: HTMLElement[] = [];
  rows.forEach((row, index) => {
    const box = boxes[index]!;
    const offscreen =
      box.bottom < view.top - margin || box.top > view.bottom + margin;
    if (offscreen && heights[index]! > 0) {
      row.style.containIntrinsicSize = `auto ${heights[index]}px`;
      row.style.contentVisibility = 'auto';
      row.style.flexShrink = '0';
      held.push(row);
    }
  });
  return () => {
    for (const row of held) {
      row.style.removeProperty('content-visibility');
      row.style.removeProperty('contain-intrinsic-size');
      row.style.removeProperty('flex-shrink');
    }
  };
}
