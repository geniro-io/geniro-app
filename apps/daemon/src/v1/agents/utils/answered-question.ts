import type { EntityManager } from '@mikro-orm/sqlite';

import type { ItemDao } from '../dao/item.dao';
import { storedCardQuestions } from './card-questions';
import { asRecord, asString, parseJsonColumn } from './json-util';

/**
 * The newest answer the user gave to a question of the thread's agents after
 * `afterSeq`, or null. A question they skipped is not answered, and the verdict
 * on any other card (a command, a plan, a proposal) answers no question; nor
 * did they see one answered under a permission given ahead.
 */
export async function newestAnswerAfter(
  itemDao: Pick<ItemDao, 'rowsOfKinds' | 'rowsByPayloadId'>,
  runId: string,
  afterSeq: number,
  em?: EntityManager,
): Promise<{ seq: number; at: string } | null> {
  const allowed = (
    await itemDao.rowsOfKinds(
      runId,
      ['approval_verdict'],
      { after: afterSeq },
      em,
    )
  ).flatMap((row) => {
    const verdict = asRecord(parseJsonColumn(row.payload));
    const id = asString(verdict?.id);
    return id !== null && verdict?.allow === true && verdict.ahead !== true
      ? [{ id, row }]
      : [];
  });
  if (allowed.length === 0) {
    return null;
  }
  const questions = new Set(
    (
      await itemDao.rowsByPayloadId(
        runId,
        ['approval_request'],
        allowed.map(({ id }) => id),
        undefined,
        em,
      )
    ).flatMap((row) => {
      const request = asRecord(parseJsonColumn(row.payload));
      const id = asString(request?.id);
      return id !== null && storedCardQuestions(request?.questions).length > 0
        ? [id]
        : [];
    }),
  );
  const newest = allowed.findLast(({ id }) => questions.has(id));
  return newest === undefined
    ? null
    : { seq: newest.row.seq, at: newest.row.createdAt.toISOString() };
}
