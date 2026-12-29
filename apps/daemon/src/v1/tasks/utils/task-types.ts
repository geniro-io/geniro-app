import {
  type InstructionKind,
  TASK_TYPES,
  type TaskType,
} from '../tasks.types';
import { labelKey } from './label-match';

export interface TaskTypeFacts {
  name: string;
  meaning: string;
  result: string;
}

export const TASK_TYPE_FACTS: Record<TaskType, TaskTypeFacts> = {
  feature: {
    name: 'Feature',
    meaning: 'something that does not exist and is needed',
    result: 'a pull request',
  },
  improvement: {
    name: 'Improvement',
    meaning: 'something that exists and should be better',
    result: 'a pull request',
  },
  bug: {
    name: 'Bug',
    meaning: 'something that works wrongly',
    result: 'a pull request with a check that failed before the fix',
  },
  task: {
    name: 'Task',
    meaning: 'tech debt, tests, clean-up and everything else',
    result: 'the work done and described in the report',
  },
  research: {
    name: 'Research',
    meaning: 'a question to answer, or a plan before any code',
    result: 'a report, a specification or a prototype, and no product code',
  },
  epic: {
    name: 'Initiative',
    meaning: 'a large goal made of several tasks',
    result: 'every task closed and the whole checked',
  },
};

/** The type a label names (`Bugs` names `bug`), matched as similar labels are; null for an ordinary label. */
export function typeNamedBy(label: string): TaskType | null {
  const key = labelKey(label);
  return TASK_TYPES.find((type) => type === key) ?? null;
}

/** The labels with instructions among a project's rows, its own spelling after every project's. */
export function instructedLabelsOf(
  rows: readonly {
    kind: InstructionKind;
    label: string;
    projectId: string | null;
  }[],
): string[] {
  return rows
    .filter(({ kind }) => kind === 'label')
    .sort((a, b) => Number(a.projectId !== null) - Number(b.projectId !== null))
    .map(({ label }) => label);
}

export function expectedResultLine(type: TaskType): string {
  const { name, result } = TASK_TYPE_FACTS[type];
  return `This card is a ${name}. What it should end with: ${result}.`;
}
