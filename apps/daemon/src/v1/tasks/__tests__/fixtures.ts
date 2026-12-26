import type { LabelInstructionWire } from '../tasks.types';
import type { TaskInstructionParts } from '../utils/label-instructions-prompt';

/**
 * One label-instruction row as `LabelInstructionsService.forTask` answers it.
 *
 * Annotated rather than cast, so a field the wire gains cannot go missing here
 * and still compile.
 */
export const aLabelInstruction = (
  over: Partial<LabelInstructionWire> = {},
): LabelInstructionWire => ({
  id: 'li-1',
  projectId: null,
  kind: 'label',
  label: 'bug',
  instructions: 'Write a regression test.',
  createdAt: '2026-09-15T00:00:00.000Z',
  updatedAt: '2026-09-15T00:00:00.000Z',
  ...over,
});

/** What `LabelInstructionsService.forTask` answers for an ordinary task. */
export const instructionParts = (
  rows: readonly LabelInstructionWire[],
): TaskInstructionParts => ({ type: 'task', rows, epicBrief: null });
