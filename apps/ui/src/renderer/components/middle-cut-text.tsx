import { useMemo } from 'react';

import { fitsWithin } from './fits-within';
import { cn } from './ui/utils';
import { useElementSize } from './use-element-size';

/** `text` with as much of its middle left out, behind one ellipsis, as `fits` asks for. */
export function cutMiddle(
  text: string,
  fits: (candidate: string) => boolean,
): string {
  if (fits(text)) {
    return text;
  }
  const letters = [...text];
  const cut = (kept: number): string => {
    const head = Math.floor(kept / 2);
    return `${letters.slice(0, head).join('')}…${letters.slice(letters.length - (kept - head)).join('')}`;
  };
  let low = 1;
  let high = letters.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(cut(middle))) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return cut(low);
}

/** One line whose both ends say something (a path, a branch name): short of room it loses its middle, and the whole text is its tooltip. */
export function MiddleCutText({
  text,
  className,
  whenCut,
}: {
  text: string;
  className?: string;
  /** Drawn after the line only while it is cut: a press that shows the whole text, for a phone and the keyboard, which have no tooltip. */
  whenCut?: React.ReactNode;
}): React.JSX.Element {
  const [measure, { width }, element] = useElementSize<HTMLSpanElement>();
  const shown = useMemo(() => {
    const fits = fitsWithin(element, width, text);
    return fits === null ? text : cutMiddle(text, fits);
  }, [element, width, text]);
  return (
    <>
      {/* The hidden copy of the whole text sizes the box, so cutting never narrows it. */}
      <span
        ref={measure}
        data-slot="middle-cut-text"
        data-full={text}
        title={text}
        className={cn(
          'block max-w-full min-w-0 overflow-hidden text-ellipsis whitespace-pre before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-full)]',
          className,
        )}>
        {shown}
      </span>
      {shown === text ? null : whenCut}
    </>
  );
}
