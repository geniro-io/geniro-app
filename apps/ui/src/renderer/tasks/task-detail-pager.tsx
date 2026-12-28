import { ChevronDown, ChevronUp } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { Button } from '../components/ui/button';
import { pointerWasLastInput } from '../components/ui/last-input';

export interface TaskPlace {
  label: string;
  index: number;
  total: number;
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
}

type Way = 'previous' | 'next';

/** Each step opens a page of its own, so the key that took it asks the next one for focus. */
let steppedBy: Way | null = null;

/** Where the task stands in the list it was opened from, and the steps through it. */
export function TaskPager({
  place,
}: {
  place: TaskPlace | null;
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
      data-slot="task-pager"
      className="flex shrink-0 items-center gap-[2px]">
      <span className="px-[4px] text-[12.5px] whitespace-nowrap text-hint tabular-nums">
        {place.index + 1} / {place.total}
      </span>
      <Button
        ref={previous}
        variant="ghost"
        size="icon"
        aria-label="Previous task"
        title="Previous task"
        disabled={place.onPrevious === null}
        onClick={step('previous', place.onPrevious)}>
        <ChevronUp className="size-[14px]" aria-hidden />
      </Button>
      <Button
        ref={next}
        variant="ghost"
        size="icon"
        aria-label="Next task"
        title="Next task"
        disabled={place.onNext === null}
        onClick={step('next', place.onNext)}>
        <ChevronDown className="size-[14px]" aria-hidden />
      </Button>
    </span>
  );
}
