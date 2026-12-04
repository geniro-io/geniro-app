import { createHash } from 'node:crypto';

import type { RunWire } from '../../agents/chat.types';

const FINISH_KEY_HASH_CHARS = 16;

/**
 * What a thread's finish is, so the same finish read again is not news: its
 * recorded outcome, else the goals that derived one, else its Done card.
 */
export function finishKeyOf(run: RunWire): string {
  const { outcome } = run;
  if (outcome === null || outcome === undefined) {
    return JSON.stringify(['card']);
  }
  if (outcome.source === 'goals') {
    return JSON.stringify([
      'goals',
      run.goals.map((goal) => [goal.id, goal.status]),
    ]);
  }
  return JSON.stringify([
    'outcome',
    outcome.seq ?? null,
    outcome.kind,
    outcome.summary,
  ]);
}

/** Whether no recorded outcome names the thread's finish, so the time it finished must. */
export function finishCarriesAttention(run: RunWire): boolean {
  return (
    run.outcome === null ||
    run.outcome === undefined ||
    run.outcome.source === 'goals'
  );
}

/**
 * A short, stable name for one finish of a thread: the board's `finishKey`,
 * the finish its Done news is announced once for, and the part of a
 * dismissal that tells one finish from the next. A finish no recorded outcome
 * names — none at all, or one its goals derive — carries the time it last
 * finished too (`attentionAt`), so a thread that runs again and finishes again
 * is a new finish even when its goals did not change, while a later row
 * written to a finished thread is not.
 */
export function finishKeyHash(run: RunWire): string {
  const finish = finishKeyOf(run);
  const basis = finishCarriesAttention(run)
    ? JSON.stringify([finish, run.attentionAt ?? null])
    : finish;
  return createHash('sha256')
    .update(basis)
    .digest('hex')
    .slice(0, FINISH_KEY_HASH_CHARS);
}
