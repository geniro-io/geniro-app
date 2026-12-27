import { z } from 'zod';

import { labelInstructionFieldsSchema } from '../../../tasks/dto/label-instruction.dto';
import { TaskTypeSchema } from '../../../tasks/tasks.types';
import { toolInputSchema } from '../tool-args';

const fields = labelInstructionFieldsSchema.omit({ kind: true }).extend({
  id: z
    .string()
    .min(1)
    .optional()
    .describe('The id of the instruction to change; omitted creates a new one'),
  label: labelInstructionFieldsSchema.shape.label
    .optional()
    .describe('The label whose cards read this. Pass `label` or `type`'),
  type: TaskTypeSchema.optional().describe(
    'The task type whose cards read this, instead of a label',
  ),
});

export const saveLabelInstructionsArgsSchema = fields
  .strict()
  .refine(({ label, type }) => (label === undefined) !== (type === undefined), {
    message: 'pass either `label` or `type`',
  })
  .transform(({ label, type, ...rest }) => ({
    ...rest,
    kind: type === undefined ? ('label' as const) : ('type' as const),
    label: (type ?? label)!,
  }));

export function saveLabelInstructionsSchema(): Record<string, unknown> {
  return toolInputSchema(fields);
}
