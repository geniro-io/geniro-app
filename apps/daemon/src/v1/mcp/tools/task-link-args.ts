import { z } from 'zod';

/** `attach_task` / `detach_task`'s `thread`: listed only to the command center's manager. */
export const TASK_LINK_THREAD_ARG = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe(
    "Command center only: the roster thread to link (its handle, id or exact title). Leave out to link your own thread; anyone else's call naming a thread is refused.",
  );
