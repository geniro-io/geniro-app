import type { CommandCenterCard } from '../command-center.types';
import { finishStands } from './board-column';
import { lastAskedAt } from './finish-key';

/** What a thread's Done cards were dismissed at, as the dismissal row keeps it. */
export interface FinishDismissal {
  finishKey: string | null;
  dismissedAt: Date;
}

/**
 * Whether a board thread waits on the user's decision: a finish the board
 * names, not dismissed, whose flag stands or whose recorded outcome asks the
 * user for something nothing came after.
 *
 * TWIN PARSER: `apps/ui/src/renderer/command-center/board-attention.ts`
 * (`boardAttentionOf`'s `decision`, over `decisionTextOf` and
 * `chats/thread-done-context.ts` `isFinishDismissed`), the reading the Inbox,
 * the header and the strip above the composer draw.
 */
export function decisionStands(
  card: Pick<
    CommandCenterCard,
    'run' | 'column' | 'finishKey' | 'reply' | 'outcomeOutdated'
  >,
  dismissal: FinishDismissal | null,
): boolean {
  if (
    card.run.status === 'failed' ||
    !finishStands(card.run, card.column) ||
    card.finishKey === null
  ) {
    return false;
  }
  if (dismissal !== null && finishDismissed(card, dismissal)) {
    return false;
  }
  if ((card.run.flag?.message.trim() ?? '') !== '') {
    return true;
  }
  const outdated = card.outcomeOutdated || card.reply !== null;
  return !outdated && (card.run.outcome?.needsYou?.trim() ?? '') !== '';
}

function finishDismissed(
  card: Pick<CommandCenterCard, 'run' | 'finishKey'>,
  dismissal: FinishDismissal,
): boolean {
  if (dismissal.finishKey === card.finishKey) {
    return true;
  }
  const askedAt = lastAskedAt(card.run);
  return (
    askedAt !== null && dismissal.dismissedAt.getTime() >= Date.parse(askedAt)
  );
}
