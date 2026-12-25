import type { EntityManager } from '@mikro-orm/sqlite';

import type { ItemDao } from '../dao/item.dao';
import { cardIdsOf } from './answered-cards';
import { deferredAnswerMessage } from './host-question';
import { asBoolean, asRecord, asString, parseJsonColumn } from './json-util';

/** Whose a message shown as not sent is: an answer to `memberId`, any other message, or an answer nobody can be named for. */
export type UnsentOwner =
  | { kind: 'asker'; memberId: string }
  | { kind: 'message' }
  | { kind: 'unknown' };

/**
 * Who asked what a user row answers. The row names them, or the card it
 * answers. One marked "not sent" before rows did is the lead's when nobody else
 * ever asked, else it is matched by its words with an answer given earlier.
 * It is `unknown` when that names nobody, or when somebody else's question has
 * no answer on record: this row may be it.
 */
export async function unsentOwner(
  itemDao: Pick<ItemDao, 'rowsByPayloadId' | 'rowsOfKinds'>,
  runId: string,
  row: { seq: number; payload: string },
  lead: string | null,
  em: EntityManager,
): Promise<UnsentOwner> {
  const fields = asRecord(parseJsonColumn(row.payload));
  const named = asString(fields?.answerFor);
  if (named !== null) {
    return { kind: 'asker', memberId: named };
  }
  const cardIds = cardIdsOf(fields);
  if (cardIds.length > 0) {
    return onlyAsker(
      (
        await itemDao.rowsByPayloadId(
          runId,
          ['approval_request'],
          cardIds,
          undefined,
          em,
        )
      ).map(askerOf),
    );
  }
  if (
    asString(fields?.clientMessageId) !== null ||
    asString(fields?.deliveryId) === null
  ) {
    return { kind: 'message' };
  }
  const text = asString(fields?.text);
  const asked: (string | null)[] = [];
  const matched: (string | null)[] = [];
  const unanswered = new Map<string | null, string | null>();
  for (const card of await itemDao.rowsOfKinds(
    runId,
    ['approval_request', 'approval_verdict'],
    { before: row.seq },
    em,
  )) {
    const said = asRecord(parseJsonColumn(card.payload));
    const id = asString(said?.id);
    if (card.kind === 'approval_request') {
      asked.push(askerOf(card));
      unanswered.set(id, askerOf(card));
      continue;
    }
    unanswered.delete(id);
    const answer = asString(said?.answer);
    if (
      asBoolean(said?.allow) &&
      answer !== null &&
      deferredAnswerMessage(true, answer) === text
    ) {
      matched.push(askerOf(card));
    }
  }
  if (asked.length > 0 && asked.every((asker) => asker === lead)) {
    return onlyAsker(asked);
  }
  return matched.length === 0
    ? { kind: 'unknown' }
    : onlyAsker([...matched, ...unanswered.values()]);
}

function askerOf(row: {
  memberId: string | null;
  payload: string;
}): string | null {
  return (
    row.memberId ?? asString(asRecord(parseJsonColumn(row.payload))?.nodeId)
  );
}

function onlyAsker(askers: readonly (string | null)[]): UnsentOwner {
  const [memberId, ...others] = new Set(askers);
  return typeof memberId === 'string' && others.length === 0
    ? { kind: 'asker', memberId }
    : { kind: 'unknown' };
}
