import * as React from 'react';

import { cn } from '../components/ui/utils';

/**
 * Why a card can no longer be answered: its turn ended, the agent stopped
 * waiting while the turn went on (an `unanswerable` row's `cause: 'withdrawn'`),
 * the daemon answered a verdict that it holds no such request (`closed`,
 * whose reason it does not give), or the user typed on past a suggestion
 * (`moved-on`).
 */
export type ExpiryCause = 'turn-ended' | 'withdrawn' | 'closed' | 'moved-on';

/** The cause of the card drawn inside; a card drawn outside the transcript reads `turn-ended`. */
export const ExpiryCauseContext =
  React.createContext<ExpiryCause>('turn-ended');

const EXPIRED_WORDS: Readonly<Record<ExpiryCause, string>> = {
  'turn-ended': '⏱ expired — the turn ended before an answer',
  withdrawn: '⏱ expired — the agent stopped waiting for an answer',
  closed: '⏱ expired — it is no longer waiting for an answer',
  'moved-on': '⏱ expired — you went on without it',
};

export function expiredText(cause: ExpiryCause): string {
  return EXPIRED_WORDS[cause];
}

/** The one line an expired card says in place of its buttons. */
export function ExpiredNote({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  const cause = React.useContext(ExpiryCauseContext);
  return (
    <p className={cn('m-0 text-[12px] text-hint', className)}>
      {expiredText(cause)}
    </p>
  );
}
