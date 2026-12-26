import { CloseTodoSchema } from '../../../agents/chat.types';
import { toolInputSchema } from '../tool-args';

/** `close_todo`'s arguments — generated from the schema they are parsed with. */
export function closeTodoSchema(): Record<string, unknown> {
  return toolInputSchema(CloseTodoSchema);
}
