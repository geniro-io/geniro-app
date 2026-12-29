import type { CardQuestion } from '../../agents/adapters/adapter.types';
import type { PendingApproval } from '../../agents/services/approval-registry';
import { asksForSecret } from '../../agents/utils/card-questions';
import { asRecord } from '../../agents/utils/json-util';
import { redactSecrets } from '../../diagnostics/utils/redact';
import type { TriggerView } from '../triggers.types';

export const ANSWER_IN_GENIRO: TriggerView = {
  kind: 'note',
  text: 'The agent is waiting for you in Geniro. This one can only be answered there.',
};

/**
 * What a pending request looks like away from Geniro, or {@link ANSWER_IN_GENIRO}:
 * a hidden answer, a question with nothing to pick beside others, and every
 * card that is not the agent asking or asking leave are Geniro's own.
 */
export function requestView(
  cardId: string,
  entry: Pick<PendingApproval, 'question' | 'agentCall' | 'toolName' | 'input'>,
  questions: readonly CardQuestion[],
): TriggerView {
  if (entry.question) {
    const answerable =
      questions.length > 0 &&
      !asksForSecret(questions) &&
      (questions.length === 1 ||
        questions.every(({ options }) => options.length > 0));
    return answerable
      ? { kind: 'question', cardId, questions }
      : ANSWER_IN_GENIRO;
  }
  return entry.agentCall === true
    ? {
        kind: 'permission',
        cardId,
        toolName: entry.toolName,
        request: requestText(entry.input),
      }
    : ANSWER_IN_GENIRO;
}

/** Everything the call was given, so nothing is approved unseen: a command first, then the rest as it stands. */
function requestText(input: unknown): string {
  const { command, ...rest } = asRecord(input) ?? { input };
  const lines =
    typeof command === 'string'
      ? [command, ...(Object.keys(rest).length === 0 ? [] : [pretty(rest)])]
      : [pretty(asRecord(input) ?? input)];
  return visible(redactSecrets(lines.join('\n\n')));
}

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? '';
}

/** A character that draws nothing or turns the text around is written out: it could hide a part of the command. */
function visible(text: string): string {
  return text.replace(
    /[\p{Cf}\p{Co}\p{Zl}\p{Zp}]|(?![\n\t])\p{Cc}/gu,
    (char) => `\\u{${char.codePointAt(0)!.toString(16)}}`,
  );
}
