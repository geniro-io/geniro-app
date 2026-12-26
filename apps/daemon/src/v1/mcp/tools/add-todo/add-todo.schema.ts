import { AddTodoSchema } from '../../../agents/chat.types';
import { toolInputSchema } from '../tool-args';

/** `add_todo`'s arguments — generated from the schema they are parsed with. */
export function addTodoSchema(): Record<string, unknown> {
  return toolInputSchema(AddTodoSchema);
}
