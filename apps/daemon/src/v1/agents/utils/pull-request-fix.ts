import type {
  PullRequestFixChoice,
  PullRequestFixConfig,
  RunPullRequestFix,
} from '../chat.types';

export interface FixChoice {
  choice: PullRequestFixChoice | null;
  /** When the user made it, ISO-8601. */
  at: string | null;
}

/** Whether a choice was made after `at`; one made without a time is the oldest. */
export function madeAfter(choice: FixChoice, at: string | null): boolean {
  return (
    at === null ||
    (choice.at !== null && Date.parse(choice.at) > Date.parse(at))
  );
}

/** Whether fixing is on for a thread, by its own switch and the general one. */
export function chatFixOf(
  chat: FixChoice,
  app: Pick<PullRequestFixConfig, 'autoFix' | 'offSince'>,
): RunPullRequestFix {
  if (chat.choice === 'off') {
    return { on: false, from: 'chat' };
  }
  if (chat.choice === 'on' && madeAfter(chat, app.offSince)) {
    return { on: true, from: 'chat' };
  }
  return { on: app.autoFix, from: 'app' };
}
