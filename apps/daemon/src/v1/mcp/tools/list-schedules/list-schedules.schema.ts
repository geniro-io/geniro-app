import { z } from 'zod';

import { toolInputSchema } from '../tool-args';

export const ListSchedulesArgsSchema = z.strictObject({
  projectId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "A project's id or name. Leave it out for this chat's project, or every project when the chat has none.",
    ),
  scheduleId: z
    .string()
    .min(1)
    .optional()
    .describe(
      'One schedule by its id, answered with its whole prompt. Never with projectId.',
    ),
});

export function listSchedulesSchema(): Record<string, unknown> {
  return toolInputSchema(ListSchedulesArgsSchema);
}
