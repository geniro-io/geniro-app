import type { CardQuestion } from '../../agents/adapters/adapter.types';
import type { PendingApproval } from '../../agents/services/approval-registry';
import { asksForSecret } from '../../agents/utils/card-questions';
import { asRecord } from '../../agents/utils/json-util';
import { redactSecrets } from '../../diagnostics/utils/redact';
import type { TriggerView } from '../triggers.types';

const ABOUT_MAX_CHARS = 200;

/** Said in place of a card that only Geniro can show. */
export function answerInGeniro(question: boolean): TriggerView {
  return {
    kind: 'note',
    text: question
      ? 'The agent asks something that can only be answered in Geniro. What it says after that stays there until you write here again.'
      : 'The agent is waiting for you in Geniro. This one can only be answered there.',
  };
}

/**
 * What a pending request looks like away from Geniro, or {@link answerInGeniro}:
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
      : answerInGeniro(true);
  }
  return entry.agentCall === true
    ? {
        kind: 'permission',
        cardId,
        toolName: entry.toolName,
        request: requestText(entry.input),
      }
    : answerInGeniro(false);
}

/** The text in parts that each fit, cut where a line ends if one does. */
export function partsOf(
  text: string,
  fits: (part: string) => boolean,
): string[] {
  const parts: string[] = [];
  let rest = text;
  while (!fits(rest)) {
    let most = 1;
    for (let over = rest.length; over - most > 1;) {
      const middle = Math.floor((most + over) / 2);
      if (fits(rest.slice(0, middle))) {
        most = middle;
      } else {
        over = middle;
      }
    }
    const lineEnd = rest.lastIndexOf('\n', most);
    const cut =
      lineEnd > 0
        ? lineEnd
        : most > 1 && /[\uD800-\uDBFF]/.test(rest[most - 1]!)
          ? most - 1
          : most;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(lineEnd > 0 ? cut + 1 : cut);
  }
  return [...parts, rest];
}

/** The view with every registered secret in it masked. */
export function maskedView(view: TriggerView): TriggerView {
  switch (view.kind) {
    case 'permission':
      return {
        ...view,
        toolName: redactSecrets(view.toolName),
        request: redactSecrets(view.request),
      };
    case 'question':
      return {
        ...view,
        questions: view.questions.map((question) => ({
          ...question,
          question: redactSecrets(question.question),
          options: question.options.map((option) => ({
            ...option,
            label: redactSecrets(option.label),
            description:
              option.description === null
                ? null
                : redactSecrets(option.description),
          })),
        })),
      };
    case 'progress':
      return {
        ...view,
        steps: view.steps.map((step) => ({
          ...step,
          title: redactSecrets(step.title),
        })),
      };
    default:
      return { ...view, text: redactSecrets(view.text) };
  }
}

/** The request in one line, for when it is no longer open; nothing for one only Geniro shows. */
export function aboutView(view: TriggerView): string {
  switch (view.kind) {
    case 'permission':
      return shorten(`${view.toolName}: ${view.request.split('\n', 1)[0]}`);
    case 'question':
      return shorten(
        redactSecrets(view.questions.map(({ question }) => question).join(' ')),
      );
    default:
      return '';
  }
}

function shorten(text: string): string {
  return text.length > ABOUT_MAX_CHARS
    ? `${text.slice(0, ABOUT_MAX_CHARS)}…`
    : text;
}

/** Everything the call was given, so nothing is approved unseen: a command first, then each other value under its name. */
function requestText(input: unknown): string {
  const { command, ...rest } = asRecord(input) ?? { input };
  const values = Object.entries(
    typeof command === 'string' ? rest : (asRecord(input) ?? { input }),
  ).map(([name, value]) => `${name}: ${written(value)}`);
  return visible(
    redactSecrets(
      [
        ...(typeof command === 'string' ? [command] : []),
        ...(values.length === 0 ? [] : [values.join('\n')]),
      ].join('\n\n'),
    ),
  );
}

/** A text of several lines stays quoted, so no part of it reads as another value. */
function written(value: unknown): string {
  return typeof value === 'string' && !/[\r\n]/.test(value)
    ? value
    : (JSON.stringify(value, null, 2) ?? '');
}

/** A character that draws nothing or turns the text around is written out: it could hide a part of the command. */
function visible(text: string): string {
  return text.replace(
    /[\p{Cf}\p{Co}\p{Zl}\p{Zp}]|(?![\n\t])\p{Cc}/gu,
    (char) => `\\u{${char.codePointAt(0)!.toString(16)}}`,
  );
}
