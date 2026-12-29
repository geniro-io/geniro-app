import type {
  PullRequestFixConfig,
  PullRequestFixState,
} from '../../agents/chat.types';
import {
  chatFixOf,
  type FixChoice,
  madeAfter,
} from '../../agents/utils/pull-request-fix';

/**
 * Whether geniro fixes one pull request. The narrowest choice decides: the pull
 * request's, then the thread's, then the general one. An "on" holds only while
 * it is newer than every "off" wider than it, so switching a thread or the app
 * off ends each "on" inside it, and switching them on undoes no "off" below.
 */
export function fixStateOf(
  pr: FixChoice & { openedAt: string },
  chat: FixChoice,
  app: PullRequestFixConfig,
): PullRequestFixState {
  if (pr.choice === 'off') {
    return { on: false, from: 'pull_request' };
  }
  if (
    pr.choice === 'on' &&
    madeAfter(pr, app.offSince) &&
    (chat.choice !== 'off' || madeAfter(pr, chat.at))
  ) {
    return { on: true, from: 'pull_request' };
  }
  const wider = chatFixOf(chat, app);
  if (
    wider.on &&
    wider.from === 'app' &&
    Date.parse(pr.openedAt) < Date.parse(app.followSince)
  ) {
    return { on: false, from: 'opened_before' };
  }
  return wider;
}
