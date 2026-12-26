import {
  type AnswerQuestionAnswer,
  type AnswerQuestionInput,
  AnswerQuestionSchema,
} from '../../../agents/chat.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

/** An `answer_question` call's arguments, or why they cannot be read. */
export function readAnswerQuestionArgs(
  args: Record<string, unknown>,
): ToolArgs<AnswerQuestionInput> {
  return readToolArgs(AnswerQuestionSchema.strict(), args);
}

/**
 * A call's answer, one JSON document first.
 *
 * TWIN PARSER: the renderer's `answer_question` row
 * (`apps/ui/src/renderer/chats/script-describe.ts`) reads it back.
 */
export function answerQuestionResultText(answer: AnswerQuestionAnswer): string {
  const json = JSON.stringify(answer);
  switch (answer.status) {
    case 'answered':
      return answer.delivered
        ? json
        : `${json}\nThe thread's agent has not taken it yet; it does as soon as its turn allows. Do not send it again.`;
    case 'refused':
      return `${json}\nNothing was sent to the thread.`;
    case 'unresolved':
      return `${json}\nNothing was sent: name the thread by one of the candidates.`;
  }
}
