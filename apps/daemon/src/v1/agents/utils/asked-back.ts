import type { EntityManager } from '@mikro-orm/sqlite';

import type { CardQuestion } from '../adapters/adapter.types';
import type { HostQuestion } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import { cardIdsOf } from './answered-cards';
import { answersByQuestion, storedCardQuestions } from './card-questions';
import { asRecord, asString, parseJsonColumn } from './json-util';

/** How many of the run's newest answers are searched for the one that asked back. */
const VERDICTS_READ = 20;

/**
 * A question put again because the user answered it with one of their own.
 *
 * TWIN PARSER: `askedBackOf` in
 * `apps/ui/src/renderer/chats/asked-back-payload.ts` reads it off the question
 * row and off the relayed card.
 */
export interface AskedBack {
  /** What the agent says to what the user asked. */
  reply: string;
  /** What the user asked; absent when it was not said on an earlier card of this question. */
  words?: string;
  /** That earlier card, which was therefore never answered. */
  requestId?: string;
}

/**
 * What a question's row spreads in when its agent passed a `reply`. The user's
 * words are read off the run's own rows, never taken from the agent.
 */
export async function askedBackFields(
  itemDao: Pick<
    ItemDao,
    'newestRowsOfKinds' | 'rowsByPayloadId' | 'latestUserMessage'
  >,
  runId: string,
  memberId: string | null,
  questions: readonly HostQuestion[],
  reply: string | null,
  em?: EntityManager,
): Promise<{ askedBack?: AskedBack }> {
  if (reply === null) {
    return {};
  }
  const verdicts = await itemDao.newestRowsOfKinds(
    runId,
    ['approval_verdict'],
    VERDICTS_READ,
    em,
  );
  const answered = verdicts
    .filter((row) => row.memberId === memberId)
    .flatMap((row) => {
      const verdict = asRecord(parseJsonColumn(row.payload));
      const id = asString(verdict?.id);
      return id === null || verdict?.allow !== true || verdict.returned === true
        ? []
        : [{ id, seq: row.seq, words: asString(verdict.answer) }];
    });
  const requests = await itemDao.rowsByPayloadId(
    runId,
    ['approval_request'],
    answered.map(({ id }) => id),
    undefined,
    em,
  );
  const cards = new Map(
    requests.map((row) => {
      const request = asRecord(parseJsonColumn(row.payload));
      return [
        asString(request?.id),
        storedCardQuestions(request?.questions),
      ] as const;
    }),
  );
  const newest = answered.findLast(
    ({ id }) => (cards.get(id)?.length ?? 0) > 0,
  );
  if (
    newest === undefined ||
    !asksOneOf(questions, cards.get(newest.id)!) ||
    (newest.words !== null && picksOnly(newest.words, cards.get(newest.id)!)) ||
    (await wroteAfter(itemDao, runId, newest.seq, em))
  ) {
    return { askedBack: { reply } };
  }
  return {
    askedBack: {
      reply,
      ...(newest.words === null ? {} : { words: newest.words }),
      requestId: newest.id,
    },
  };
}

/** Whether an answer picks options alone: a word of the user's own in it may be a question back. */
export function picksOnly(
  answer: string,
  questions: readonly CardQuestion[],
): boolean {
  return answersByQuestion(answer, questions).every((value, index) =>
    isPicks(
      (value ?? answer).trim(),
      questions[index]!.options.map(({ label }) => label.trim()),
    ),
  );
}

function isPicks(value: string, labels: readonly string[]): boolean {
  return (
    value === '' ||
    labels.some(
      (label) =>
        value === label ||
        (value.startsWith(`${label}, `) &&
          isPicks(value.slice(label.length + 2), labels)),
    )
  );
}

/** An agent that asks again may reword the question or retype its options, rarely both. */
function asksOneOf(
  questions: readonly HostQuestion[],
  earlier: readonly CardQuestion[],
): boolean {
  const labelsOf = (options: readonly { label: string }[]): string =>
    JSON.stringify(options.map(({ label }) => label));
  return questions.some((question) =>
    earlier.some(
      (card) =>
        card.question === question.question ||
        labelsOf(card.options) === labelsOf(question.options),
    ),
  );
}

/** Whether the user typed a message after that answer: what the agent replies to is then that message. */
async function wroteAfter(
  itemDao: Pick<ItemDao, 'latestUserMessage'>,
  runId: string,
  seq: number,
  em?: EntityManager,
): Promise<boolean> {
  const message = await itemDao.latestUserMessage(runId, em);
  if (message === null || message.seq < seq) {
    return false;
  }
  const payload = asRecord(parseJsonColumn(message.payload));
  return (
    (asString(payload?.text) ?? '').trim() !== '' &&
    cardIdsOf(payload).length === 0
  );
}
