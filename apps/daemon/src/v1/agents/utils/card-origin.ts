import type { CardQuestion } from '../adapters/adapter.types';
import { asksForSecret } from './card-questions';

/**
 * Who a card comes from, which decides whether an access key may answer it: a
 * question to the user, the agent CLI asking to run a shell command of its own,
 * or anything else, a file it wants to read or change included, which only
 * Geniro's own screens answer.
 */
export type CardOrigin = 'question' | 'cli_command' | 'geniro';

/** What an `approval_request` row keeps of it; a row without it is `geniro`. */
export function cardOriginField(origin: CardOrigin): {
  cardOrigin?: CardOrigin;
} {
  return origin === 'geniro' ? {} : { cardOrigin: origin };
}

export function readCardOrigin(value: unknown): CardOrigin {
  return value === 'question' || value === 'cli_command' ? value : 'geniro';
}

/** The origin of a card an agent CLI's own request raises. */
export function cliCardOrigin(
  request: {
    ownCommand?: true;
    questions?: readonly CardQuestion[];
  },
  isQuestion: boolean,
): CardOrigin {
  if (isQuestion) {
    return asksForSecret(request.questions) ? 'geniro' : 'question';
  }
  return request.ownCommand === true ? 'cli_command' : 'geniro';
}
