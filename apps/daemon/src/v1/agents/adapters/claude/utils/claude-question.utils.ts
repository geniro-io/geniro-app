/**
 * Projections over claude's AskUserQuestion tool input (the probe-verified
 * shape:
 * `{ questions: [{ question, header, options: [{ label, … }], multiSelect }] }`)
 * for the M4 Q&A bridge. Defensive throughout — a malformed or
 * version-drifted payload degrades to empty projections, never a throw
 * (the raw payload still reaches the transcript row untouched).
 *
 * The payload is read ONCE, into the card ({@link claudeCardQuestions}), and
 * everything else is built from that: the renderer draws it, and the caller's
 * envelope is `adapterQuestionOf` over it, so a calling agent can never be
 * offered a label or a header the card would not show.
 */

import {
  cardQuestions,
  repliesByQuestion,
} from '../../../utils/card-questions';
import { asArray, asRecord, asString } from '../../../utils/json-util';
import type { CardQuestion } from '../../adapter.types';

/**
 * An AskUserQuestion input as the user's question card — including each
 * option's `description` and `preview`, which only the card shows.
 */
export function claudeCardQuestions(input: unknown): CardQuestion[] {
  return cardQuestions(
    asArray(asRecord(input)?.questions).map((entry) => {
      const question = asRecord(entry);
      return {
        question: asString(question?.question),
        header: asString(question?.header),
        multiSelect: question?.multiSelect === true,
        options: asArray(question?.options).map((value) => {
          const option = asRecord(value);
          return {
            label: asString(option?.label),
            description: asString(option?.description),
            preview: asString(option?.preview),
          };
        }),
      };
    }),
  );
}

/**
 * Fold an answer into the tool input claude hands back to AskUserQuestion: the
 * whole of it on `response`, and each question's own part on `answers`, keyed
 * by the question's text, which claude keeps unique on a card.
 *
 * What a Code Mode script receives, measured on claude 2.1.341 (the model reads
 * `response` when both are set) — a script gets only the fields written here,
 * so without `answers` its map is empty:
 *
 *   answers only  → { questions, answers: { "Pick a colour?": "Red" } }
 *   response only → { questions, answers: {}, response: "Red" }
 *   both          → { questions, answers: { "Pick a colour?": "Red" }, response: "Red" }
 */
export function withResponse(input: unknown, answer: string): unknown {
  const cards = claudeCardQuestions(input);
  const replies = repliesByQuestion(answer, cards);
  const answers = Object.fromEntries(
    cards.flatMap((card, index) => {
      const reply = replies[index] ?? null;
      return reply === null ? [] : [[card.question, reply]];
    }),
  );
  return {
    ...asRecord(input),
    ...(cards.length > 0 ? { answers } : {}),
    response: answer,
  };
}
