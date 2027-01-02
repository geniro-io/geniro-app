import type { EntityManager } from '@mikro-orm/sqlite';

import type { ItemDao } from '../dao/item.dao';
import { readHostQuestions } from './host-question';
import { asRecord, asString, parseJsonColumn } from './json-util';
import type { AskedQuestions } from './standing-questions';

/** What the card `cardId` asked, with its row's payload; null when the row puts no question. */
export async function storedQuestion(
  itemDao: Pick<ItemDao, 'rowsByPayloadId'>,
  runId: string,
  cardId: string,
  em: EntityManager,
): Promise<{
  asked: AskedQuestions;
  payload: Record<string, unknown>;
} | null> {
  const [row] = await itemDao.rowsByPayloadId(
    runId,
    ['approval_request'],
    [cardId],
    undefined,
    em,
  );
  const payload = asRecord(parseJsonColumn(row?.payload ?? null));
  const input = asRecord(payload?.input);
  const questions = input === null ? [] : readHostQuestions(input);
  return payload === null || questions.length === 0
    ? null
    : { asked: { title: asString(input?.title), questions }, payload };
}
