import type { TaskDetachAnswer } from '../../../agents/chat.types';
import type { ToolArgs } from '../../mcp.types';
import { cardName } from '../attach-task/attach-task.reader';
import { readToolArgs } from '../tool-args';
import {
  type DetachTaskArgs,
  DetachTaskArgsSchema,
} from './detach-task.schema';

/** A `detach_task` call's arguments, or why they cannot be read. */
export function readDetachTaskArgs(
  args: Record<string, unknown>,
): ToolArgs<DetachTaskArgs> {
  return readToolArgs(DetachTaskArgsSchema, args);
}

/** The answer as the agent reads it. */
export function detachTaskResultText(answer: TaskDetachAnswer): string {
  return `Unlinked ${cardName(answer.key, answer.title)} from the thread. The card stays in ${answer.status}; the thread no longer works it.`;
}
