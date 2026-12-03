import { cva } from 'class-variance-authority';
import {
  CircleCheckBig,
  Flag,
  type LucideIcon,
  TriangleAlert,
} from 'lucide-react';

import { EventRow } from '../components/transcript-card';
import type { MilestoneKind, MilestonePayload } from './milestone-payload';

const KIND_VIEW: Record<
  MilestoneKind,
  { label: string; Icon: LucideIcon; tone: 'hint' | 'warning' | 'success' }
> = {
  progress: { label: 'Milestone', Icon: Flag, tone: 'hint' },
  problem: { label: 'Problem found', Icon: TriangleAlert, tone: 'warning' },
  done: { label: 'Done', Icon: CircleCheckBig, tone: 'success' },
};

const iconVariants = cva('', {
  variants: {
    tone: {
      hint: '',
      warning: 'text-attention',
      success: 'text-success',
    },
  },
});

/**
 * A step an agent reported to its run's timeline (`milestone`), as one quiet
 * line: icon, what happened with its kind in ink, the time. The icon's colour
 * carries the kind (attention for a problem, success for a finish); the words
 * say it too.
 */
export function MilestoneRow({
  milestone,
  author,
  time,
}: {
  milestone: MilestonePayload;
  /** The reporting member's name, or null in a chat with no team. */
  author: string | null;
  time?: string;
}): React.JSX.Element {
  const { label, Icon, tone } = KIND_VIEW[milestone.kind];
  return (
    <EventRow
      data-slot="milestone"
      data-kind={milestone.kind}
      icon={<Icon aria-hidden="true" className={iconVariants({ tone })} />}
      time={time === undefined || time === '' ? null : <time>{time}</time>}>
      <b>{label}</b>
      {author === null ? null : <> · {author}</>}
      {' — '}
      {milestone.text}
    </EventRow>
  );
}
