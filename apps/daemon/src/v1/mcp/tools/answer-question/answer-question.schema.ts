import { AnswerQuestionSchema } from '../../../agents/chat.types';
import { toolInputSchema } from '../tool-args';

/** `answer_question`'s arguments — generated from the schema they are parsed with. */
export function answerQuestionSchema(): Record<string, unknown> {
  return toolInputSchema(AnswerQuestionSchema);
}
