import type { ItemWire } from '../chat.types';
import { asArray, asRecord, payloadString } from './json-util';

/** The seq of the newest `recommendations` row, or null when there is none. */
export function newestRecommendationsSeq(
  rows: readonly ItemWire[],
): number | null {
  let newest: number | null = null;
  for (const row of rows) {
    if (
      row.kind === 'recommendations' &&
      (newest === null || row.seq > newest)
    ) {
      newest = row.seq;
    }
  }
  return newest;
}

function proposalIdsOf(row: ItemWire): string[] {
  return asArray(asRecord(row.payload)?.proposals).flatMap((proposal) => {
    const id = payloadString(proposal, 'id');
    return id === null ? [] : [id];
  });
}

/**
 * The lessons whose newest outcome settles them. A `pending` one, saved and
 * awaiting the user's Approve, still waits.
 */
function decidedLessonIds(rows: readonly ItemWire[]): Set<string> {
  const newest = new Map<string, { seq: number; status: string | null }>();
  for (const row of rows) {
    const id =
      row.kind === 'lesson_outcome'
        ? payloadString(row.payload, 'proposalId')
        : null;
    if (id !== null && (newest.get(id)?.seq ?? -1) < row.seq) {
      newest.set(id, {
        seq: row.seq,
        status: payloadString(row.payload, 'status'),
      });
    }
  }
  return new Set(
    [...newest].flatMap(([id, outcome]) =>
      outcome.status === 'pending' ? [] : [id],
    ),
  );
}

/**
 * The cards of a run still waiting on the user, whatever page a client holds:
 * the newest recommendations card when no Apply names it (an older card never
 * waits), each lessons card with a lesson no `lesson_outcome` settles, and the
 * outcomes already written for those lessons cards. In seq order.
 *
 * `rows` are the run's `recommendations`, `lessons` and `lesson_outcome`
 * rows; `appliedCardSeqs` the `cardSeq` of every Apply sent after the newest
 * recommendations card.
 */
export function foldWaitingCards(
  rows: readonly ItemWire[],
  appliedCardSeqs: ReadonlySet<number>,
): ItemWire[] {
  const newest = newestRecommendationsSeq(rows);
  const decided = decidedLessonIds(rows);
  const waiting: ItemWire[] = [];
  const waitingLessonIds = new Set<string>();
  for (const row of rows) {
    if (row.kind === 'recommendations') {
      const items = asArray(asRecord(row.payload)?.items);
      if (
        row.seq === newest &&
        items.length > 0 &&
        !appliedCardSeqs.has(row.seq)
      ) {
        waiting.push(row);
      }
    } else if (row.kind === 'lessons') {
      const ids = proposalIdsOf(row);
      if (ids.some((id) => !decided.has(id))) {
        waiting.push(row);
        ids.forEach((id) => waitingLessonIds.add(id));
      }
    }
  }
  const outcomes = rows.filter(
    (row) =>
      row.kind === 'lesson_outcome' &&
      waitingLessonIds.has(payloadString(row.payload, 'proposalId') ?? ''),
  );
  return [...waiting, ...outcomes].sort((a, b) => a.seq - b.seq);
}
