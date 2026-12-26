import type {
  SuggestedRepliesConfig,
  SuggestedRepliesState,
} from '../suggested-replies.types';

/** What is known of the chosen model's agent and profile, read without asking its CLI. */
export interface ChosenWriterFacts {
  canAsk: boolean;
  installed: boolean;
  /** Known signed out; an unread login is not one. */
  signedOut: boolean;
  /** Whether the agent's own list, once read, leaves the model out. */
  missing: boolean;
}

/** How many requests in a row must go unanswered before the user is told. */
export const NOT_ANSWERING_AFTER = 3;

/**
 * Whether replies can be suggested under these settings, or what stands in the
 * way. Only what is known counts against a model: an unread list or login does
 * not. A thread's own troubles show on the thread, so only the chosen model is
 * checked before it is asked.
 */
export function suggestedRepliesStateOf(
  config: SuggestedRepliesConfig,
  facts: {
    anyWriter: boolean;
    chosen: ChosenWriterFacts | null;
    unanswered: number;
  },
): SuggestedRepliesState {
  if (!config.enabled) {
    return 'off';
  }
  if (!facts.anyWriter) {
    return 'no_writer';
  }
  if (config.writer === null) {
    return 'no_model';
  }
  if (config.writer === 'chosen') {
    if (!config.chosen?.model || facts.chosen === null) {
      return 'no_model';
    }
    if (!facts.chosen.canAsk) {
      return 'cannot_ask';
    }
    if (!facts.chosen.installed) {
      return 'not_installed';
    }
    if (facts.chosen.signedOut) {
      return 'signed_out';
    }
    if (facts.chosen.missing) {
      return 'model_missing';
    }
  }
  return facts.unanswered >= NOT_ANSWERING_AFTER ? 'not_answering' : 'ready';
}

const QUIET_STATES: readonly SuggestedRepliesState[] = [
  'off',
  'ready',
  'no_writer',
];

/** Whether only the user can put this state right. */
export function needsUser(state: SuggestedRepliesState): boolean {
  return !QUIET_STATES.includes(state);
}
