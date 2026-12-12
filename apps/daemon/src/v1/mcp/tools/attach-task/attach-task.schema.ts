import { z } from 'zod';

import { TASK_LINK_THREAD_ARG } from '../task-link-args';
import { toolInputSchema } from '../tool-args';

export const AttachTaskArgsSchema = z.strictObject({
  task: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe('The board card: its key (GEN-12) or its id.'),
  thread: TASK_LINK_THREAD_ARG.optional(),
});

export type AttachTaskArgs = z.infer<typeof AttachTaskArgsSchema>;

/** `attach_task`'s arguments — generated from the schema they are parsed with; `thread` only for a caller that may name one. */
export function attachTaskSchema(withThread: boolean): Record<string, unknown> {
  return toolInputSchema(
    withThread
      ? AttachTaskArgsSchema
      : AttachTaskArgsSchema.omit({ thread: true }),
  );
}
