import { ChevronDown, ChevronUp } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { Button } from './ui/button';
import { pointerWasLastInput } from './ui/last-input';

/** Where the open item stands in the list it was opened from. */
export interface ListPlace {
  /** The list, by name. */
  label: string;
  index: number;
  total: number;
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
}

type Way = 'previous' | 'next';

/** Each step opens a page of its own, so the key that took it asks the next one for focus. */
let steppedBy: Way | null = null;

/** Where the open item stands in the list it was opened from ("2 / 6"), and the steps through it. */
export function ListPager({
  place,
  what,
  more = false,
}: {
  place: ListPlace | null;
  what: 'task' | 'document';
  /** The list goes on past what was read: "2 / 50+". */
  more?: boolean;
}): React.JSX.Element | null {
  const previous = useRef<HTMLButtonElement | null>(null);
  const next = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const way = steppedBy;
    steppedBy = null;
    if (way === null) {
      return;
    }
    const [wanted, other] =
      way === 'previous' ? [previous, next] : [next, previous];
    (wanted.current?.disabled === false ? wanted : other).current?.focus();
  }, []);
  if (place === null || place.index === -1) {
    return null;
  }
  const step = (way: Way, go: (() => void) | null) => (): void => {
    if (!pointerWasLastInput()) {
      steppedBy = way;
    }
    go?.();
  };
  return (
    <span
      data-slot="list-pager"
      className="flex shrink-0 items-center gap-[2px]">
      <span className="px-[4px] text-[12.5px] whitespace-nowrap text-hint tabular-nums">
        {place.index + 1} / {place.total}
        {more ? '+' : null}
      </span>
      <Button
        ref={previous}
        variant="ghost"
        size="icon"
        aria-label={`Previous ${what}`}
        title={`Previous ${what}`}
        disabled={place.onPrevious === null}
        onClick={step('previous', place.onPrevious)}>
        <ChevronUp className="size-[14px]" aria-hidden />
      </Button>
      <Button
        ref={next}
        variant="ghost"
        size="icon"
        aria-label={`Next ${what}`}
        title={`Next ${what}`}
        disabled={place.onNext === null}
        onClick={step('next', place.onNext)}>
        <ChevronDown className="size-[14px]" aria-hidden />
      </Button>
    </span>
  );
}
