import { z } from 'zod';

import {
  type RunGoal,
  RunGoalSchema,
  type StoredThreadOutcome,
  StoredThreadOutcomeSchema,
  type ThreadOutcome,
  type ThreadOutcomeKind,
} from '../chat.types';
import { userDecides } from './goal-check-rules';
import { parseJsonColumn } from './json-util';

const RunGoalsColumnSchema = z.array(RunGoalSchema);

export function writeRunGoals(goals: readonly RunGoal[]): string {
  return JSON.stringify(goals);
}

/** A run's goals column; an unreadable one reads as none. */
export function readRunGoals(column: string | null): RunGoal[] {
  if (column === null) {
    return [];
  }
  const parsed = RunGoalsColumnSchema.safeParse(parseJsonColumn(column));
  return parsed.success ? parsed.data : [];
}

export function writeThreadOutcome(outcome: StoredThreadOutcome): string {
  return JSON.stringify(outcome);
}

export function readThreadOutcome(
  column: string | null,
): StoredThreadOutcome | null {
  if (column === null) {
    return null;
  }
  const parsed = StoredThreadOutcomeSchema.safeParse(parseJsonColumn(column));
  return parsed.success ? parsed.data : null;
}

export interface OutcomeGoal {
  status: RunGoal['status'];
  unprovenAtTurnEnd?: boolean | null;
}

/**
 * The outcome goals alone say, once every goal is closed: of the goals not
 * dropped, all achieved is success, some partial, none failed. Null while a goal
 * is still open — the thread has not ended by its goals — and when none counts.
 * An achieved goal whose check did not hold at the end of the last turn is not
 * closed for this.
 */
export function outcomeKindFromGoals(
  goals: readonly OutcomeGoal[],
): ThreadOutcomeKind | null {
  const counted = goals.filter((goal) => goal.status !== 'dropped');
  if (
    counted.length === 0 ||
    counted.some(
      (goal) =>
        goal.status === 'open' ||
        (goal.status === 'achieved' && goal.unprovenAtTurnEnd === true),
    )
  ) {
    return null;
  }
  const achieved = counted.filter((goal) => goal.status === 'achieved').length;
  if (achieved === counted.length) {
    return 'success';
  }
  return achieved > 0 ? 'partial' : 'failed';
}

const GOAL_TEXT_SHOWN = 80;

function goalNamed(goal: Pick<RunGoal, 'id' | 'text'>): string {
  const text = goal.text.trim();
  return `${goal.id} ("${text.length > GOAL_TEXT_SHOWN ? `${text.slice(0, GOAL_TEXT_SHOWN)}…` : text}")`;
}

/** Why a goal's check does not prove it now, as the agent and the feed read it. */
export function unprovenReason(
  goal: Pick<RunGoal, 'status' | 'check'>,
): string {
  const { check, status } = goal;
  if (check === undefined) {
    return 'no check';
  }
  if (userDecides(check)) {
    return status === 'not_achieved'
      ? 'closed as not_achieved'
      : check.shown === undefined
        ? 'only the user can confirm it, and nothing was shown to them yet: send goals complete for it'
        : 'it waits for the user to confirm what you showed them';
  }
  if (check.activity === 'waiting_approval' || !check.approved) {
    return "its command waits on the user's permission";
  }
  if (check.activity === 'queued' || check.activity === 'running') {
    return 'its check is still running';
  }
  if (check.result === 'failed') {
    return `its check failed${check.exitCode === null ? '' : ` with exit ${check.exitCode}`}`;
  }
  if (check.result === 'timed_out') {
    return `its check was stopped after ${check.timeoutMinutes} min`;
  }
  if (
    check.result === 'passed' &&
    check.proof === 'stale' &&
    !check.neverStale
  ) {
    return 'out of date: the code changed after its check passed';
  }
  if (check.lastAttempt === 'moved') {
    return 'the code changed while its check ran';
  }
  if (check.lastAttempt === 'could_not_start') {
    return 'its check could not start';
  }
  return status === 'achieved' || check.result === 'none'
    ? 'its check has not passed yet'
    : `closed as ${status}`;
}

/** What a success is refused with while a goal's own check does not prove it, whoever sends it. */
export function unprovenGoalsRefusal(
  unproven: readonly RunGoal[],
  open: readonly Pick<RunGoal, 'id' | 'text'>[] = [],
): string {
  const listed = unproven
    .map((goal) => `${goalNamed(goal)} — ${unprovenReason(goal)}`)
    .join('; ');
  const alsoOpen =
    open.length === 0
      ? ''
      : ` Still open, with no check: ${open.map(goalNamed).join(', ')} — close each with goals complete too.`;
  const waitsForUser = unproven.every(
    ({ check }) => userDecides(check) && check?.shown !== undefined,
  );
  if (waitsForUser && open.length === 0) {
    return (
      `Not recorded: only the user can confirm ${unproven.length === 1 ? 'this goal' : 'these goals'}: ${listed}. ` +
      'There is nothing left for you to do about it: give your answer, record no outcome and end your turn. Once they confirm, the thread counts as a success by itself. ' +
      'Record partial or failed only if the work itself fell short.'
    );
  }
  return (
    `Not recorded: Geniro checks ${unproven.length === 1 ? 'this goal' : 'these goals'}, and ${unproven.length === 1 ? 'it is' : 'they are'} not proven on the code as it is now: ${listed}.${alsoOpen} ` +
    'Finish every edit first, then send goals complete with status achieved for each and wait for the result; only then send this outcome and your answer again. ' +
    (unproven.some(({ check }) => userDecides(check))
      ? 'A goal only the user can confirm is not yours to wait for. '
      : '') +
    "Dropping or changing a goal the user wrote, or one whose check failed, is the user's to allow on a card. " +
    'Record partial or failed if some stay unproven.'
  );
}

/**
 * What a success for the whole thread is refused with while goals stand open:
 * their ids, and what to do with each. geniro closes none of them itself.
 */
export function openGoalsRefusal(
  open: readonly Pick<RunGoal, 'id' | 'text'>[],
): string {
  const listed = open.map(goalNamed).join(', ');
  return (
    `Not recorded: ${open.length === 1 ? 'goal' : 'goals'} ${listed} ${open.length === 1 ? 'is' : 'are'} still open, ` +
    'and a success for the whole thread says every goal was met. Check each against what the user asked most recently, ' +
    'then close it with goals complete: achieved with the evidence, dropped if the request no longer wants it, ' +
    'or not_achieved with the reason. geniro closes none of them for you. ' +
    'Then send the success again, or record partial or failed if some stay unmet.'
  );
}

/**
 * Whether a recorded success contradicts the goals: a goal not dropped is
 * still open or was closed not achieved. Only a recorded outcome can diverge.
 */
export function outcomeDivergesFromGoals(
  outcome: Pick<StoredThreadOutcome, 'kind' | 'source'>,
  goals: readonly Pick<RunGoal, 'status'>[],
): boolean {
  return (
    outcome.source === 'recorded' &&
    outcome.kind === 'success' &&
    goals.some(
      (goal) => goal.status !== 'dropped' && goal.status !== 'achieved',
    )
  );
}

type ClosableGoal = OutcomeGoal & Partial<Pick<RunGoal, 'closedAt'>>;

/** When the last goal that counts closed, or null when none has a close time. */
function goalsClosedAt(goals: readonly ClosableGoal[]): string | null {
  let latest: string | null = null;
  for (const { status, closedAt } of goals) {
    if (
      status !== 'dropped' &&
      typeof closedAt === 'string' &&
      (latest === null || Date.parse(closedAt) > Date.parse(latest))
    ) {
      latest = closedAt;
    }
  }
  return latest;
}

/** A thread's served outcome: the recorded one, else the one its goals derive. */
export function threadOutcomeOf(
  recorded: StoredThreadOutcome | null,
  goals: readonly ClosableGoal[],
): ThreadOutcome | null {
  if (recorded !== null) {
    return {
      ...recorded,
      at: recorded.at ?? null,
      divergesFromGoals: outcomeDivergesFromGoals(recorded, goals),
      needsYou: recorded.needsYou ?? null,
      action: recorded.action ?? null,
      mainPage: recorded.mainPage ?? null,
    };
  }
  const kind = outcomeKindFromGoals(goals);
  return kind === null
    ? null
    : {
        kind,
        summary: null,
        source: 'goals',
        seq: null,
        at: goalsClosedAt(goals),
        divergesFromGoals: false,
        needsYou: null,
        action: null,
        mainPage: null,
      };
}
