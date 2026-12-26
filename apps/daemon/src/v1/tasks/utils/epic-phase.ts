import type { EpicCheckResult, EpicCheckState } from '../epics.types';
import {
  type EpicNeed,
  type EpicPhase,
  isClosedStatus,
  type TaskStatus,
} from '../tasks.types';

export interface EpicFacts {
  status: TaskStatus;
  /** Its planner's thread is working. */
  planning: boolean;
  /** A plan or a change nobody answered. */
  proposed: boolean;
  /** Conditions the approved plan sets for the whole. */
  criteria: number;
  tasks: readonly { status: TaskStatus }[];
  check: EpicCheckState | null;
}

/** The one place an epic's phase is told. */
export function epicPhaseOf(epic: EpicFacts): EpicPhase {
  if (epic.status === 'done' || epic.status === 'canceled') {
    return epic.status;
  }
  if (epic.tasks.length === 0) {
    return epic.proposed ? 'plan_ready' : epic.planning ? 'planning' : 'draft';
  }
  if (epic.tasks.some((task) => !isClosedStatus(task.status))) {
    return 'working';
  }
  if (epic.check === 'finished' || epic.criteria === 0) {
    return 'checked';
  }
  return epic.check === 'running' ? 'checking' : 'check_waiting';
}

export function epicNeedsOf(
  epic: Pick<EpicFacts, 'proposed' | 'check'>,
  phase: EpicPhase,
): EpicNeed | null {
  if (phase === 'done' || phase === 'canceled') {
    return null;
  }
  if (epic.proposed) {
    return 'approve';
  }
  return phase === 'checked' ||
    (phase === 'check_waiting' && epic.check === 'failed')
    ? 'check'
    : null;
}

/** Each task's step: 1 with nothing to wait for inside the epic, else one past the latest it waits for. */
export function epicSteps(
  tasks: readonly { id: string; waitsFor: readonly string[] }[],
): ReadonlyMap<string, number> {
  const waits = new Map(tasks.map((task) => [task.id, task.waitsFor]));
  const steps = new Map<string, number>();
  const stepOf = (id: string, seen: ReadonlySet<string>): number => {
    const known = steps.get(id);
    if (known !== undefined) {
      return known;
    }
    const inside = (waits.get(id) ?? []).filter(
      (other) => waits.has(other) && !seen.has(other),
    );
    const step =
      1 +
      inside.reduce(
        (latest, other) =>
          Math.max(latest, stepOf(other, new Set([...seen, other]))),
        0,
      );
    steps.set(id, step);
    return step;
  };
  for (const task of tasks) {
    stepOf(task.id, new Set([task.id]));
  }
  return steps;
}

/** What a finished check left open: conditions the work does not meet, and those nobody could check. */
export function openConditions(
  results: readonly Pick<EpicCheckResult, 'verdict'>[],
): { unmet: number; unchecked: number } {
  const count = (verdict: EpicCheckResult['verdict']): number =>
    results.filter((result) => result.verdict === verdict).length;
  return { unmet: count('not_met'), unchecked: count('not_checked') };
}
