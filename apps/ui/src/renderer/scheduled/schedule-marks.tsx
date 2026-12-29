import { Spinner } from '../components/ui/spinner';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import { LIVE_CLASS, TAG_CLASS } from '../tasks/board-state';
import type { FireMark } from './schedule-model';

/** A schedule's or a run's state, in the look of a task's. */
export function ScheduleMark({
  mark,
  className,
}: {
  mark: FireMark;
  className?: string;
}): React.JSX.Element {
  return mark.live === true ? (
    <span data-slot="schedule-mark" className={cn(LIVE_CLASS, className)}>
      <Spinner className="size-[12px]" />
      {mark.word}
    </span>
  ) : (
    <Tag
      data-slot="schedule-mark"
      variant="type"
      hue={mark.hue}
      className={cn(TAG_CLASS, className)}>
      {mark.word}
    </Tag>
  );
}
