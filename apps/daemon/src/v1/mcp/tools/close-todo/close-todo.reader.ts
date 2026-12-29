import {
  type CloseTodoAnswer,
  type CloseTodoInput,
  CloseTodoSchema,
} from '../../../agents/chat.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

/** A `close_todo` call's arguments, or why they cannot be read. */
export function readCloseTodoArgs(
  args: Record<string, unknown>,
): ToolArgs<CloseTodoInput> {
  return readToolArgs(CloseTodoSchema.strict(), args);
}

export function closeTodoResultText(answer: CloseTodoAnswer): string {
  switch (answer.status) {
    case 'closed':
      return `Ticked off (id ${answer.id}): ${answer.text}`;
    case 'already_closed':
      return `Already ticked off (id ${answer.id}): ${answer.text}`;
    case 'not_yours':
      return `Item ${answer.id} was added by the user, not by you: only they can tick it off. Nothing changed.`;
    case 'not_found':
      return `No item has the id ${answer.id}. Nothing changed.`;
  }
}

/** Whether the call changed nothing for a reason the agent must act on. */
export function closeTodoRefused(answer: CloseTodoAnswer): boolean {
  return answer.status === 'not_yours' || answer.status === 'not_found';
}
