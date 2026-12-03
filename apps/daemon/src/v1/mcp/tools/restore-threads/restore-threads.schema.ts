import { RestoreThreadsSchema } from '../../../agents/chat.types';
import { toolInputSchema } from '../tool-args';

/** `restore_threads`' arguments — generated from the schema they are parsed with. */
export function restoreThreadsSchema(): Record<string, unknown> {
  return toolInputSchema(RestoreThreadsSchema);
}
