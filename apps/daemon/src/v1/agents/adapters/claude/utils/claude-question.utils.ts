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

import { cardQuestions } from '../../../utils/card-questions';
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
 * Fold an answer into the tool input claude hands back to AskUserQuestion.
 *
 * Every answer rides on `response`, the field the model reads. A lone question
 * also carries `answers`, keyed by the question's own text. What a Code Mode
 * script receives, measured on claude 2.1.341 (the model reads `response` when
 * both are set):
 *
 *   answers only  → { questions, answers: { "Pick a colour?": "Red" } }
 *   response only → { questions, answers: {}, response: "Red" }
 *   both          → { questions, answers: { "Pick a colour?": "Red" }, response: "Red" }
 *   two questions → { questions, answers: {}, response: "Pick a colour?: Red\nPick a size?: Small" }
 */
export function withResponse(input: unknown, answer: string): unknown {
  const questions = claudeCardQuestions(input);
  const keyed =
    questions.length === 1
      ? { answers: { [questions[0]!.question]: answer } }
      : {};
  return { ...asRecord(input), ...keyed, response: answer };
}
