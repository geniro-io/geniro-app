import { z } from 'zod';

import { TASK_LINK_THREAD_ARG } from '../task-link-args';
import { toolInputSchema } from '../tool-args';

export const DetachTaskArgsSchema = z.strictObject({
  task: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe(
      "The board card's key (GEN-12) or id, to make sure the right link is removed. Leave out to unlink whatever card the thread holds.",
    ),
  thread: TASK_LINK_THREAD_ARG.optional(),
});

export type DetachTaskArgs = z.infer<typeof DetachTaskArgsSchema>;

/** `detach_task`'s arguments — generated from the schema they are parsed with; `thread` only for a caller that may name one. */
export function detachTaskSchema(withThread: boolean): Record<string, unknown> {
  return toolInputSchema(
    withThread
      ? DetachTaskArgsSchema
      : DetachTaskArgsSchema.omit({ thread: true }),
  );
}
