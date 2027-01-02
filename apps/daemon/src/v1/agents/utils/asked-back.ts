import type { EntityManager } from '@mikro-orm/sqlite';

import type { CardQuestion } from '../adapters/adapter.types';
import type { HostQuestion } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import { cardIdsOf } from './answered-cards';
import { answersByQuestion, storedCardQuestions } from './card-questions';
import { asRecord, asString, parseJsonColumn } from './json-util';
import { isReturnedQuestion } from './thread-message-text';

const AGAIN_WITH_REPLY =
  'with the questions and options word for word as before, and your whole answer to them in `reply`, not in the question. The card then comes back with your answer and the options, also where they answered from another chat.';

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
  /** The team member who says it; absent in a chat of one agent. */
  by?: string;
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
  by: string | null,
  em?: EntityManager,
): Promise<{ askedBack?: AskedBack }> {
  if (reply === null) {
    return {};
  }
  const said = { reply, ...(by === null ? {} : { by }) };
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
    return { askedBack: said };
  }
  return {
    askedBack: {
      ...said,
      ...(newest.words === null ? {} : { words: newest.words }),
      requestId: newest.id,
    },
  };
}

/**
 * What puts a question again with the agent's answer beside it: the tool that
 * asked it, Geniro's when the CLI's own did, or the CLI's own where Geniro's
 * cannot be called.
 */
export type AsksAgainWith = 'this tool' | 'geniro' | 'cli';

const ASK_AGAIN: Record<AsksAgainWith, string> = {
  'this tool': `call this tool again ${AGAIN_WITH_REPLY}`,
  geniro: `call Geniro’s \`ask_user_question\`, not this tool, ${AGAIN_WITH_REPLY}`,
  cli: 'ask it again with this tool, the options word for word as before and your whole answer to them at the start of the question text.',
};

/**
 * Follows an answer the USER gave in words of their own; null for any other. It
 * is never part of their text, so none of it reads as theirs.
 */
export function ownWordsNote(
  answer: string,
  questions: readonly CardQuestion[],
  again: AsksAgainWith,
): string | null {
  return isReturnedQuestion(answer) || picksOnly(answer, questions)
    ? null
    : `(Geniro: these are the user’s own words, not one of your options. If they decide it, go on. If they ask you something or want it explained, the question is still open: ${ASK_AGAIN[again]} An explanation in your reply text or your reasoning alone may never reach them.)`;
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
