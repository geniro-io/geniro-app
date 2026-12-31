import { createHash } from 'node:crypto';

import type { RunWire } from '../../agents/chat.types';
import type { CommandCenterColumn } from '../command-center.types';
import { finishStands } from './board-column';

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

/** When the thread last asked for the user: its finish, or a flag raised after it. */
export function lastAskedAt(
  run: Pick<RunWire, 'attentionAt' | 'flag'>,
): string | null {
  const finishedAt = run.attentionAt ?? null;
  const flaggedAt = run.flag?.at;
  return finishedAt !== null &&
    flaggedAt !== undefined &&
    Date.parse(flaggedAt) > Date.parse(finishedAt)
    ? flaggedAt
    : finishedAt;
}

/** A short, stable name for one failure of a thread: the time it last stopped. */
export function failureKeyHash(run: RunWire): string {
  return createHash('sha256')
    .update(JSON.stringify(['failed', run.attentionAt ?? null]))
    .digest('hex')
    .slice(0, FINISH_KEY_HASH_CHARS);
}

/** The user's newest message to a thread: its seq, when, and its text. */
export interface ThreadReply {
  seq: number;
  at: string;
  text: string;
}

/**
 * The user's newest message to a thread when it was written after the outcome
 * the thread's card shows, so that outcome no longer says what is open; null
 * while the outcome is the newer of the two, or there is none. A standing flag
 * is newer than every message the user wrote, which lowers it.
 */
export function replyAfterOutcome(
  run: Pick<RunWire, 'outcome' | 'flag'>,
  newest: ThreadReply | null | undefined,
): ThreadReply | null {
  const outcome = run.outcome ?? null;
  if (
    outcome === null ||
    (run.flag ?? null) !== null ||
    newest === null ||
    newest === undefined
  ) {
    return null;
  }
  if (outcome.seq !== null) {
    return newest.seq > outcome.seq ? newest : null;
  }
  return outcome.at !== null && Date.parse(newest.at) > Date.parse(outcome.at)
    ? newest
    : null;
}

/** The end of a turn of a thread's own flow: its seq, and when. */
export interface TurnEnd {
  seq: number;
  at: string;
}

/**
 * What came after the outcome a thread's card shows, so that outcome's
 * needsYou is no longer open: the user's newest message written after it
 * ({@link replyAfterOutcome}), or the end of a later turn of the thread's own
 * flow — one begun after the turn that recorded it — with no outcome recorded
 * since ({@link laterTurnAfterOutcome}), or the user's answer to a question of
 * its agents.
 */
export interface AfterOutcome {
  reply: ThreadReply | null;
  answer: { seq: number; at: string } | null;
  laterTurn: TurnEnd | null;
}

/**
 * The end of a later turn of the thread's own flow than the one that recorded
 * its outcome which brought news — `newsTurnEnd` — so the thread worked and finished again without recording a new
 * outcome; null while no such turn ended, while a flag stands (newer than the
 * outcome, and lowered only by the user), or for an outcome with no seq.
 */
export function laterTurnAfterOutcome(
  run: Pick<RunWire, 'outcome' | 'flag'>,
  newsTurnEnd: TurnEnd | null | undefined,
): TurnEnd | null {
  const outcome = run.outcome ?? null;
  if (
    outcome === null ||
    outcome.seq === null ||
    (run.flag ?? null) !== null ||
    newsTurnEnd === null ||
    newsTurnEnd === undefined
  ) {
    return null;
  }
  return newsTurnEnd.seq > outcome.seq ? newsTurnEnd : null;
}

/** The row that closed a thread's outcome — the user's reply first, then their answer — or null. */
export function outcomeClosedBy(
  after: AfterOutcome | null | undefined,
): { seq: number } | null {
  return after?.reply ?? after?.answer ?? after?.laterTurn ?? null;
}

/** The finish a board card is put away by: its failure while it stands failed, else the finish it names. */
export function boardFinishKey(
  run: RunWire,
  column: CommandCenterColumn,
  after: AfterOutcome | null | undefined,
): string | null {
  if (run.status === 'failed') {
    return failureKeyHash(run);
  }
  return finishStands(run, column)
    ? finishKeyHash(run, outcomeClosedBy(after))
    : null;
}

/**
 * A short, stable name for one finish of a thread: the board's `finishKey`,
 * the finish its Done news is announced once for, and the part of a
 * dismissal that tells one finish from the next. A finish no recorded outcome
 * names — none at all, or one its goals derive — carries the time it last
 * finished too (`attentionAt`), so a thread that runs again and finishes again
 * is a new finish even when its goals did not change, while a later row
 * written to a finished thread is not. A finish something closed after its
 * outcome (`closedBy`, from {@link outcomeClosedBy}: the user's answer, or a
 * later turn of the thread's own that ended) is named by that row and the time
 * it last finished too, so the thread's next finish is new even when its agent
 * recorded no new outcome. A finish with a flag standing is
 * named by that flag too, so each flag an agent raises is a finish of its own.
 */
export function finishKeyHash(
  run: RunWire,
  closedBy: { seq: number } | null = null,
): string {
  const finish = finishKeyOf(run);
  const flagSeq = run.flag?.seq ?? null;
  const basis =
    flagSeq !== null
      ? JSON.stringify([finish, 'flag', flagSeq])
      : closedBy !== null
        ? JSON.stringify([finish, run.attentionAt ?? null, closedBy.seq])
        : finishCarriesAttention(run)
          ? JSON.stringify([finish, run.attentionAt ?? null])
          : finish;
  return createHash('sha256')
    .update(basis)
    .digest('hex')
    .slice(0, FINISH_KEY_HASH_CHARS);
}
