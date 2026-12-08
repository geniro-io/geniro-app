import { withSynonymProperties } from '../../../../utils/tool-arg-synonyms';
import { ThreadMessageSendSchema } from '../../../agents/chat.types';
import { toolInputSchema } from '../tool-args';
import { MESSAGE_THREAD_SYNONYMS } from './message-thread.reader';

/** `message_thread`'s arguments — generated from the schema they are parsed with. */
export function messageThreadSchema(): Record<string, unknown> {
  return withSynonymProperties(
    toolInputSchema(ThreadMessageSendSchema),
    MESSAGE_THREAD_SYNONYMS,
  );
}
