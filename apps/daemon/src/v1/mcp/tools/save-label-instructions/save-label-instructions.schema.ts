import { z } from 'zod';

import { createLabelInstructionSchema } from '../../../tasks/dto/label-instruction.dto';
import { toolInputSchema } from '../tool-args';

export const saveLabelInstructionsArgsSchema = createLabelInstructionSchema
  .extend({
    id: z
      .string()
      .min(1)
      .optional()
      .describe(
        'The id of the instruction to change; omitted creates a new one',
      ),
  })
  .strict();

export function saveLabelInstructionsSchema(): Record<string, unknown> {
  return toolInputSchema(saveLabelInstructionsArgsSchema);
}
