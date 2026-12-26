import {
  CircleSlash,
  Hand,
  History,
  Lock,
  type LucideIcon,
  RotateCcw,
  ShieldCheck,
  ShieldX,
  Terminal,
  Trash2,
} from 'lucide-react';

import { EventRow } from '../components/transcript-card';
import { cn } from '../components/ui/utils';
import type { GoalEventView } from './system-row-view';

const LOOK: Record<
  GoalEventView['kind'],
  { icon: LucideIcon; className?: string }
> = {
  check_passed: { icon: ShieldCheck, className: 'text-success' },
  check_failed: { icon: ShieldX, className: 'text-destructive' },
  out_of_date: { icon: History },
  goal_changed: { icon: Terminal },
  goal_dropped: { icon: CircleSlash },
  goal_removed: { icon: Trash2 },
  goal_reopened: { icon: RotateCcw },
  confirm_asked: { icon: Hand, className: 'text-attention' },
  success_refused: { icon: Lock },
};

/** Something that happened to the thread's goals, as one quiet line of its flow. */
export function GoalEventLine({
  event,
  time = null,
}: {
  event: GoalEventView;
  /** The row's clock time, `HH:MM`. */
  time?: string | null;
}): React.JSX.Element {
  const { icon: Icon, className } = LOOK[event.kind];
  return (
    <EventRow
      data-slot="goal-event-row"
      data-goal-event={event.kind}
      wrapOnPhone
      icon={<Icon aria-hidden="true" className={cn(className)} />}
      time={time}>
      <b>{event.title}</b>
      {event.detail === null ? null : <> — {event.detail}</>}
    </EventRow>
  );
}
