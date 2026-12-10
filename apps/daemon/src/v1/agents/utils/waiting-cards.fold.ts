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
 * The cards of a run still waiting on the user, whatever page a client holds:
 * the newest recommendations card when no Apply names it (an older card never
 * waits), each lessons card with a lesson no `lesson_outcome` names, and the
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
  const decided = new Set(
    rows.flatMap((row) => {
      const id =
        row.kind === 'lesson_outcome'
          ? payloadString(row.payload, 'proposalId')
          : null;
      return id === null ? [] : [id];
    }),
  );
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
