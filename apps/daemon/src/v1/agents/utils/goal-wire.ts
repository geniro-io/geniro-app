import type { Goal } from '../../runs/entity/goal.entity';
import type { GoalCheck } from '../../runs/entity/goal-check.entity';
import type {
  GoalChangeCardInput,
  GoalCheckKind,
  GoalCheckSpec,
  RunGoal,
  RunGoalCheck,
} from '../chat.types';
import {
  checkKind,
  isApproved,
  isProven,
  protectionOf,
  readGoalChange,
  readShown,
  readStamp,
  readTouched,
  sameCommand,
  type StoredGoalChange,
  userDecides,
} from './goal-check-rules';

export function goalIdOf(number: number): string {
  return `g${number}`;
}

/** A goal as clients read it: its check without the output and the code's id. */
export function goalToWire(goal: Goal, check?: GoalCheck): RunGoal {
  const change = readGoalChange(goal.pendingChange ?? null);
  return {
    id: goalIdOf(goal.number),
    text: goal.text,
    source: goal.source,
    status: goal.status,
    evidence: goal.evidence,
    memberId: goal.memberId,
    createdAt: goal.createdAt.toISOString(),
    closedAt: goal.closedAt?.toISOString() ?? null,
    ...(goal.byUser === true ? { byUser: true as const } : {}),
    ...((goal.closedBy ?? null) === null ? {} : { closedBy: goal.closedBy! }),
    ...(change === null
      ? {}
      : {
          pendingChange: {
            kind: change.kind,
            requestId: change.cardRequestId,
            ...(change.text === undefined ? {} : { text: change.text }),
            ...(change.check === undefined ? {} : { check: change.check }),
            ...(change.reason === undefined ? {} : { reason: change.reason }),
          },
        }),
    ...(check === undefined ? {} : { check: checkToWire(goal, check) }),
    ...(goal.unprovenAtTurnEnd === true
      ? { unprovenAtTurnEnd: true as const }
      : {}),
  };
}

function checkToWire(goal: Goal, check: GoalCheck): RunGoalCheck {
  const stamp = readStamp(check.stamp);
  const shown = readShown(check.shown);
  return {
    ...kindField(check),
    ...(shown === null ? {} : { shown }),
    command: check.command,
    folder: check.folder,
    timeoutMinutes: check.timeoutMinutes,
    setBy: check.setBy,
    setByMember: check.setByMember,
    approved: userDecides(check) || isApproved(check),
    activity: check.activity,
    approvalRequestId: check.cardRequestId,
    result: check.result,
    lastAttempt: check.lastAttempt,
    exitCode: check.exitCode,
    startedAt: check.startedAt?.toISOString() ?? null,
    finishedAt: check.finishedAt?.toISOString() ?? null,
    touched: readTouched(check.touched),
    stamp:
      stamp === null
        ? null
        : {
            root: stamp.root,
            sha: stamp.sha,
            branch: stamp.branch,
            dirty: stamp.dirty,
          },
    stampNote: check.stampNote,
    proof: check.proof,
    neverStale: check.neverStale,
    proven: isProven(goal, check),
  };
}

/** What a change card shows: the goal as it stands and as the agent asks for it. */
export function changeCardInput(
  goal: Goal,
  check: GoalCheck | undefined,
  change: StoredGoalChange,
): GoalChangeCardInput {
  const before = {
    text: goal.text,
    check: check === undefined ? null : specOf(check),
  };
  const failing = check?.result === 'failed';
  return {
    goalId: goalIdOf(goal.number),
    kind: change.kind,
    why: protectionOf(goal, check) ?? 'requested',
    failedAt:
      (failing ? check.finishedAt : goal.checkFailedAt)?.toISOString() ?? null,
    failedExitCode: failing ? check.exitCode : null,
    before,
    after:
      change.kind === 'change'
        ? {
            text: change.text ?? goal.text,
            check: change.check === undefined ? before.check : change.check,
          }
        : null,
    reason: change.reason ?? null,
    clearsMark:
      check?.neverStale === true &&
      change.kind === 'change' &&
      ((change.text ?? goal.text) !== goal.text ||
        (change.check !== undefined &&
          (change.check === null || !sameCommand(check, change.check)))),
  };
}

export function specOf(
  check: Pick<GoalCheckSpec, 'command' | 'folder' | 'timeoutMinutes'> & {
    kind?: GoalCheckKind | null;
  },
): GoalCheckSpec {
  const { command, folder, timeoutMinutes } = check;
  return { ...kindField(check), command, folder, timeoutMinutes };
}

/** Said only where it is not a command, so a command reads as it always did. */
function kindField(check: { kind?: GoalCheckKind | null }): {
  kind?: GoalCheckKind;
} {
  return userDecides(check) ? { kind: checkKind(check) } : {};
}
