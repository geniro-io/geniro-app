import type { LabelInstructionWire, TaskType } from '../tasks.types';
import { expectedResultLine, TASK_TYPE_FACTS } from './task-types';

/** Everything a card's type, labels and epic add to its agent's instructions. */
export interface TaskInstructionParts {
  type: TaskType;
  /** In the order they are read: the most general first. */
  rows: readonly LabelInstructionWire[];
  epicBrief: string | null;
}

const PRECEDENCE =
  "Instructions for this task, the general ones first. If they disagree, the later one wins; the task's own text wins over all of them.";

export function composeLabelInstructions({
  type,
  rows,
  epicBrief,
}: TaskInstructionParts): string {
  return [expectedResultLine(type), composeInstructionRows(rows), epicBrief]
    .filter((part): part is string => part !== null)
    .join('\n\n');
}

export function composeInstructionRows(
  rows: readonly LabelInstructionWire[],
): string | null {
  return rows.length === 0
    ? null
    : [PRECEDENCE, ...rows.map(sectionOf)].join('\n\n');
}

function sectionOf(row: LabelInstructionWire): string {
  const name =
    row.kind === 'type'
      ? `Type "${TASK_TYPE_FACTS[row.label as TaskType]?.name ?? row.label}"`
      : `Label "${row.label}"`;
  return `## ${name}${row.projectId === null ? '' : ' (project)'}\n${row.instructions}`;
}
