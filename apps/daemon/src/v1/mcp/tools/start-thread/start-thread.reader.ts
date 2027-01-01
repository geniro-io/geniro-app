import {
  type StartThreadAnswer,
  type StartThreadInput,
  StartThreadSchema,
} from '../../../agents/chat.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

/** A `start_thread` call's arguments, or why they cannot be read. */
export function readStartThreadArgs(
  args: Record<string, unknown>,
): ToolArgs<StartThreadInput> {
  return readToolArgs(StartThreadSchema.strict(), args);
}

export function startThreadResultText(answer: StartThreadAnswer): string {
  if (answer.status === 'refused') {
    return `${answer.code}: ${answer.reason}`;
  }
  const filed =
    'startId' in answer
      ? 'No board card was filed.'
      : `Card ${answer.identifier ?? answer.taskId} is filed.`;
  return answer.status === 'starting'
    ? `${JSON.stringify(answer)}\nThe thread is starting now. ${filed} The user sees it work in a row of this chat; end your turn rather than wait.`
    : `${JSON.stringify(answer)}\nThe user sees one Start card for every thread you ask for in this turn, once your turn has ended. ${filed} Ask for the others now if there are any, then end your turn; what they answered is at the end of your next message.`;
}
