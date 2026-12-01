import { z } from 'zod';

import { toolInputSchema } from '../tool-args';

export const deleteLabelInstructionsArgsSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .describe('The id of the label instructions to delete'),
  })
  .strict();

export function deleteLabelInstructionsSchema(): Record<string, unknown> {
  return toolInputSchema(deleteLabelInstructionsArgsSchema);
}
