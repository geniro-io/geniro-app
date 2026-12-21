import { z } from 'zod';

import {
  type RunGoal,
  RunGoalSchema,
  type StoredThreadOutcome,
  StoredThreadOutcomeSchema,
  type ThreadOutcome,
  type ThreadOutcomeKind,
} from '../chat.types';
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

/**
 * The outcome goals alone say, once every goal is closed: of the goals not
 * dropped, all achieved is success, some partial, none failed. Null while a goal
 * is still open — the thread has not ended by its goals — and when none counts.
 */
export function outcomeKindFromGoals(
  goals: readonly Pick<RunGoal, 'status'>[],
): ThreadOutcomeKind | null {
  const counted = goals.filter((goal) => goal.status !== 'dropped');
  if (counted.length === 0 || counted.some((goal) => goal.status === 'open')) {
    return null;
  }
  const achieved = counted.filter((goal) => goal.status === 'achieved').length;
  if (achieved === counted.length) {
    return 'success';
  }
  return achieved > 0 ? 'partial' : 'failed';
}

const GOAL_TEXT_SHOWN = 80;

/**
 * What a success for the whole thread is refused with while goals stand open:
 * their ids, and what to do with each. geniro closes none of them itself.
 */
export function openGoalsRefusal(
  open: readonly Pick<RunGoal, 'id' | 'text'>[],
): string {
  const listed = open
    .map((goal) => {
      const text = goal.text.trim();
      return `${goal.id} ("${text.length > GOAL_TEXT_SHOWN ? `${text.slice(0, GOAL_TEXT_SHOWN)}…` : text}")`;
    })
    .join(', ');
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

/** When the last goal that counts closed, or null when none has a close time. */
type ClosableGoal = Pick<RunGoal, 'status'> &
  Partial<Pick<RunGoal, 'closedAt'>>;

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
        mainPage: null,
      };
}
