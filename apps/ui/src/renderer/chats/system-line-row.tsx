import { Info } from 'lucide-react';

import { EventRow } from '../components/transcript-card';

/**
 * A line the daemon wrote about its own doing, with no turn behind it and
 * nothing failed: its kind in ink, then the sentence, then the time — one
 * quiet event row beside the milestones and notes, never a centred block.
 */
export function SystemLineRow({
  caption,
  message,
  time,
}: {
  caption: string;
  message: string;
  time?: string;
}): React.JSX.Element {
  return (
    <EventRow
      data-slot="system-line"
      icon={<Info aria-hidden="true" />}
      time={time === undefined || time === '' ? null : <time>{time}</time>}
      wraps>
      <b>{caption}</b>
      {' — '}
      {message}
    </EventRow>
  );
}
