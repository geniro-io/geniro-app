import type { EntityManager } from '@mikro-orm/sqlite';

import type { ItemDao } from '../dao/item.dao';
import { deferredAnswerMessage } from './host-question';
import {
  asArray,
  asBoolean,
  asRecord,
  asString,
  parseJsonColumn,
} from './json-util';

/** Whose a message shown as not sent is: an answer to `memberId`, any other message, or an answer nobody can be named for. */
export type UnsentOwner =
  | { kind: 'asker'; memberId: string }
  | { kind: 'message' }
  | { kind: 'unknown' };

/**
 * Who asked what a row marked "not sent" answers. The row names them, or the
 * card it answers; one written before rows did is matched by its words with an
 * answer given earlier in the run, and is `unknown` when that names nobody or
 * several members, unless only the lead has ever been answered.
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
  const cardIds = asArray(fields?.cardIds).flatMap((id) => asString(id) ?? []);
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
  if (asString(fields?.clientMessageId) !== null) {
    return { kind: 'message' };
  }
  const answered = (
    await itemDao.rowsOfKinds(
      runId,
      ['approval_verdict'],
      { before: row.seq },
      em,
    )
  ).flatMap((verdict) => {
    const said = asRecord(parseJsonColumn(verdict.payload));
    const answer = asString(said?.answer);
    return asBoolean(said?.allow) && answer !== null
      ? [{ asker: askerOf(verdict), answer }]
      : [];
  });
  if (answered.every(({ asker }) => asker === lead)) {
    return { kind: 'message' };
  }
  const text = asString(fields?.text);
  return onlyAsker(
    answered
      .filter(({ answer }) => deferredAnswerMessage(true, answer) === text)
      .map(({ asker }) => asker),
  );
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
