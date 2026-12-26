import { createHash } from 'node:crypto';

import { z } from 'zod';

import type { Goal } from '../../runs/entity/goal.entity';
import type { GoalCheck } from '../../runs/entity/goal-check.entity';
import {
  type CodeStamp,
  CodeStampSchema,
  type GoalAsker,
  GoalChangeKindSchema,
  type GoalCheckKind,
  GoalCheckKindSchema,
  type GoalCheckSpec,
  GoalCheckSpecSchema,
  type GoalProofCount,
  type GoalShown,
  GoalShownSchema,
  GoalStatusSchema,
  type RunGoal,
} from '../chat.types';
import { parseJsonColumn } from './json-util';

export function checkKind(check: {
  kind?: GoalCheckKind | null;
}): GoalCheckKind {
  return check.kind ?? 'command';
}

/** Whether only the user's own word proves a goal with this check: no command runs for it. */
export function userDecides(
  check: { kind?: GoalCheckKind | null } | undefined,
): boolean {
  return check !== undefined && checkKind(check) !== 'command';
}

/** The one command and folder an approval is for: a change of either asks again. */
export function checkApprovalKey(
  check: Pick<GoalCheckSpec, 'command' | 'folder'>,
): string {
  return createHash('sha256')
    .update(`${check.command}\u0000${check.folder}`)
    .digest('hex');
}

export function isApproved(
  check: Pick<GoalCheck, 'command' | 'folder' | 'approvedKey'>,
): boolean {
  return check.approvedKey === checkApprovalKey(check);
}

/** Whether the user allowed this command in this folder, which no change of the mode takes back. */
export function isAllowedByUser(
  check: Pick<GoalCheck, 'command' | 'folder' | 'approvedKey' | 'approvedBy'>,
): boolean {
  return check.approvedBy === 'user' && isApproved(check);
}

/** Whether a check is out: queued or running, so its goal may not be changed by an agent. */
export function isChecking(check: Pick<GoalCheck, 'activity'> | undefined) {
  return check?.activity === 'queued' || check?.activity === 'running';
}

/** Whether the check's last result still stands for the code as last compared. */
export function checkHolds(
  check: Pick<GoalCheck, 'result' | 'proof' | 'neverStale'>,
): boolean {
  return (
    check.result === 'passed' &&
    (check.neverStale ||
      check.proof === 'current' ||
      check.proof === 'unidentified')
  );
}

/** Whether a goal with this check is proven: by its command, or by the user's own word, which alone proves one they decide. */
export function isProven(
  goal: Pick<Goal, 'status' | 'closedBy'>,
  check: Pick<GoalCheck, 'kind' | 'result' | 'proof' | 'neverStale'>,
): boolean {
  return (
    goal.status === 'achieved' &&
    (goal.closedBy === 'user' || (!userDecides(check) && checkHolds(check)))
  );
}

/** A goal's place in "N of M goals proven": an achieved goal with no check counts as proven. */
export function goalProven(goal: Pick<RunGoal, 'status' | 'check'>): boolean {
  return goal.status === 'achieved' && (goal.check?.proven ?? true);
}

/** The goals of a thread whose check stands in the way of a success. */
export function unprovenGoals(goals: readonly RunGoal[]): RunGoal[] {
  return goals.filter(
    (goal) =>
      goal.status !== 'dropped' &&
      goal.check !== undefined &&
      !goalProven(goal),
  );
}

/**
 * Whether an agent's change of this goal waits on the user's card: the user
 * typed or reworded it in the app, its check failed once, only the user may
 * confirm it, or it came from the user and has, or had, a check.
 */
export function asksBeforeChange(
  goal: Pick<Goal, 'byUser' | 'source' | 'checkSince' | 'checkFailedAt'>,
  check?: Pick<GoalCheck, 'kind'>,
): boolean {
  return protectionOf(goal, check) !== null;
}

export function protectionOf(
  goal: Pick<Goal, 'byUser' | 'source' | 'checkSince' | 'checkFailedAt'>,
  check?: Pick<GoalCheck, 'kind'>,
): 'typed' | 'failed' | 'confirms' | 'requested' | null {
  if (goal.byUser === true) {
    return 'typed';
  }
  if (goal.checkFailedAt !== null) {
    return 'failed';
  }
  if (userDecides(check)) {
    return 'confirms';
  }
  return goal.checkSince !== null &&
    (goal.source === 'user' || goal.byUser === null)
    ? 'requested'
    : null;
}

const GoalAskerSchema = z.object({
  memberId: z.string(),
  conversationId: z.string().nullable(),
  caller: z.string(),
});

const StoredGoalChangeSchema = z.object({
  kind: GoalChangeKindSchema,
  text: z.string().optional(),
  check: GoalCheckSpecSchema.nullable().optional(),
  reason: z.string().optional(),
  /** The goal as it was when the card was raised; one that differs retires the card. */
  basis: z.object({
    text: z.string(),
    status: GoalStatusSchema,
    kind: GoalCheckKindSchema.nullable().optional(),
    command: z.string().nullable(),
    folder: z.string().nullable(),
    timeoutMinutes: z.number().nullable(),
  }),
  askedBy: GoalAskerSchema.nullable(),
  cardRequestId: z.string(),
});

/** `run_goals.pending_change`: what an agent asked, on what, and the card it stands on. */
export type StoredGoalChange = z.infer<typeof StoredGoalChangeSchema>;

export function readGoalChange(column: string | null): StoredGoalChange | null {
  if (column === null) {
    return null;
  }
  const parsed = StoredGoalChangeSchema.safeParse(parseJsonColumn(column));
  return parsed.success ? parsed.data : null;
}

export function readAsker(column: string | null): GoalAsker | null {
  if (column === null) {
    return null;
  }
  const parsed = GoalAskerSchema.safeParse(parseJsonColumn(column));
  return parsed.success ? parsed.data : null;
}

export function readStamp(column: string | null): CodeStamp | null {
  if (column === null) {
    return null;
  }
  const parsed = CodeStampSchema.safeParse(parseJsonColumn(column));
  return parsed.success ? parsed.data : null;
}

export function readShown(column: string | null): GoalShown | null {
  if (column === null) {
    return null;
  }
  const parsed = GoalShownSchema.safeParse(parseJsonColumn(column));
  return parsed.success ? parsed.data : null;
}

export function readTouched(column: string | null): string[] {
  if (column === null) {
    return [];
  }
  const parsed = z.array(z.string()).safeParse(parseJsonColumn(column));
  return parsed.success ? parsed.data : [];
}

/** Two stamps of one content: the commit and the branch may differ. */
export function sameCode(a: CodeStamp, b: CodeStamp): boolean {
  return a.root === b.root && a.tree === b.tree;
}

type CheckIdentity = Pick<GoalCheckSpec, 'command' | 'folder'> & {
  kind?: GoalCheckKind | null;
};

export function sameCommand(a: CheckIdentity, b: CheckIdentity): boolean {
  return (
    checkKind(a) === checkKind(b) &&
    a.command === b.command &&
    a.folder === b.folder
  );
}

/** What keeps one goal from being proven, as the count words it. */
function blockerOf({
  status,
  check,
  pendingChange,
}: RunGoal): GoalProofCount['state'] {
  if (check?.activity === 'waiting_approval') {
    return 'waiting';
  }
  if (check !== undefined && isChecking(check)) {
    return 'checking';
  }
  if (status === 'not_achieved') {
    return 'unproven';
  }
  if (userDecides(check)) {
    return check?.shown !== undefined || pendingChange !== undefined
      ? 'waiting'
      : 'unproven';
  }
  if (check?.result === 'failed' || check?.result === 'timed_out') {
    return 'failed';
  }
  if (pendingChange !== undefined) {
    return 'waiting';
  }
  return check?.result === 'passed' &&
    check.lastAttempt === null &&
    check.proof === 'stale'
    ? 'stale'
    : 'unproven';
}

const PROOF_STATE_ORDER = [
  'waiting',
  'failed',
  'checking',
  'stale',
  'unproven',
] as const satisfies readonly GoalProofCount['state'][];

/**
 * "3 of 4 goals proven" of a run whose goals carry checks; null for every other.
 *
 * TWIN: `proofCount` in `apps/ui/src/renderer/chats/goal-state.ts` counts the
 * same goals for the thread itself.
 */
export function proofCountOf(goals: readonly RunGoal[]): GoalProofCount | null {
  const counted = goals.filter((goal) => goal.status !== 'dropped');
  if (counted.every((goal) => goal.check === undefined)) {
    return null;
  }
  const left = new Set(
    counted.filter((goal) => !goalProven(goal)).map(blockerOf),
  );
  return {
    proven: counted.filter(goalProven).length,
    counted: counted.length,
    state: PROOF_STATE_ORDER.find((state) => left.has(state)) ?? 'proven',
  };
}
