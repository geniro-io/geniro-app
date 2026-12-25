import { Target } from 'lucide-react';

import { EventRow } from '../components/transcript-card';
import { shortSha } from './goal-state';
import { OUTCOME_LABEL } from './goals-list';
import type {
  OutcomeProof,
  ThreadOutcomePayload,
} from './thread-outcome-payload';

const BY_WORD: ReadonlySet<OutcomeProof['state']> = new Set([
  'confirmed',
  'on_word',
  'not_proven',
]);

/** "4 of 4 goals proven on a1b2c3d", the count the chat showed then; the commit only when every check ran on it as it is. */
export function proofsLine(proofs: readonly OutcomeProof[]): string {
  const count = proofs.length;
  const proven = proofs.filter(({ state }) => state !== 'not_proven').length;
  const shas = new Set(
    proofs
      .filter(({ state }) => !BY_WORD.has(state))
      .map(({ sha, dirty }) => (dirty ? null : sha)),
  );
  const [sha] = [...shas];
  const on =
    shas.size === 1 && sha !== null && sha !== undefined
      ? ` on ${shortSha(sha)}`
      : '';
  const uncompared = proofs.some((proof) => proof.state === 'not_compared')
    ? ' (code not compared)'
    : '';
  return `${proven} of ${count} ${count === 1 ? 'goal' : 'goals'} proven${on}${uncompared}`;
}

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
      {outcome.proofs === undefined ? null : (
        <> — {proofsLine(outcome.proofs)}</>
      )}
      {outcome.summary === '' ? null : (
        <>
          {outcome.proofs === undefined ? ' — ' : ' · '}
          {outcome.summary}
        </>
      )}
      {author === null ? null : (
        <>
          {' · '}
          {author}
        </>
      )}
    </EventRow>
  );
}
