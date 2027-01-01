import { TellThreadsSchema } from '../../../agents/chat.types';
import { toolInputSchema } from '../tool-args';

/** `tell_threads`' arguments — generated from the schema they are parsed with. */
export function tellThreadsSchema(watches: boolean): Record<string, unknown> {
  return toolInputSchema(
    watches
      ? TellThreadsSchema
      : TellThreadsSchema.omit({ watch: true, permission: true }),
  );
}
