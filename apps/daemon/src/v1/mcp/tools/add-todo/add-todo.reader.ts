import {
  type AddTodoAnswer,
  type AddTodoInput,
  AddTodoSchema,
} from '../../../agents/chat.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

/** An `add_todo` call's arguments, or why they cannot be read. */
export function readAddTodoArgs(
  args: Record<string, unknown>,
): ToolArgs<AddTodoInput> {
  return readToolArgs(AddTodoSchema.strict(), args);
}

export function addTodoResultText(answer: AddTodoAnswer): string {
  switch (answer.status) {
    case 'added':
      return `Added to the user's list (id ${answer.id}): ${answer.text}`;
    case 'exists':
      return `Already on the user's list (id ${answer.id}): ${answer.text}\nNothing was added.`;
    case 'closed_by_user':
      return `The user already ticked this off at ${answer.doneAt} (id ${answer.id}): ${answer.text}\nNothing was added.`;
    case 'unresolved':
      return `${JSON.stringify(answer)}\nNothing was added: name the thread by one of the candidates.`;
  }
}
