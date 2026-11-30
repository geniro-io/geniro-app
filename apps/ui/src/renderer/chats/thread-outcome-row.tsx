import { Target } from 'lucide-react';

import { EventRow } from '../components/transcript-card';
import { OUTCOME_LABEL } from './goals-list';
import type { ThreadOutcomePayload } from './thread-outcome-payload';

/**
 * How the thread ended, as an agent recorded it (`record_outcome`), as one
 * quiet event line in its flow: the goal's verdict, its summary, the time. The
 * newest such row is the thread's outcome; the agents panel names it.
 */
export function ThreadOutcomeRow({
  outcome,
  author,
  time = null,
}: {
  outcome: ThreadOutcomePayload;
  /** The recording agent's name, or null when the row is drawn under it already. */
  author: string | null;
  /** The row's clock time, `HH:MM`. */
  time?: string | null;
}): React.JSX.Element {
  const verdict =
    outcome.kind === 'success'
      ? 'Goal closed'
      : `Goal ${OUTCOME_LABEL[outcome.kind].toLowerCase()}`;
  return (
    <EventRow
      data-slot="thread-outcome-row"
      icon={<Target aria-hidden="true" />}
      time={time}>
      <b>{verdict}</b>
      {outcome.summary === '' ? null : <> — {outcome.summary}</>}
      {author === null ? null : (
        <>
          {' · '}
          {author}
        </>
      )}
    </EventRow>
  );
}
