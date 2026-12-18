import * as React from 'react';

import { cn } from '../components/ui/utils';

/**
 * Why a card can no longer be answered: its turn ended, or the agent stopped
 * waiting while the turn went on (an `unanswerable` row's `cause: 'withdrawn'`).
 */
export type ExpiryCause = 'turn-ended' | 'withdrawn';

/** The cause of the card drawn inside; a card drawn outside the transcript reads `turn-ended`. */
export const ExpiryCauseContext =
  React.createContext<ExpiryCause>('turn-ended');

export function expiredText(cause: ExpiryCause): string {
  return cause === 'withdrawn'
    ? '⏱ expired — the agent stopped waiting for an answer'
    : '⏱ expired — the turn ended before an answer';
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
