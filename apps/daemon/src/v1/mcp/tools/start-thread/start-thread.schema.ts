import { StartThreadSchema } from '../../../agents/chat.types';
import { toolInputSchema } from '../tool-args';

/** `start_thread`'s arguments — generated from the schema they are parsed with. */
export function startThreadSchema(watches: boolean): Record<string, unknown> {
  return toolInputSchema(
    watches
      ? StartThreadSchema
      : StartThreadSchema.omit({ watch: true, note: true }),
  );
}
