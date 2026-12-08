import {
  type ThreadMessageAnswer,
  type ThreadMessageSend,
  ThreadMessageSendSchema,
} from '../../../agents/chat.types';
import { threadMessageReasonWords } from '../../../agents/utils/thread-message-text';
import {
  applyArgSynonyms,
  type ArgSynonyms,
} from '../../../../utils/tool-arg-synonyms';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

export const MESSAGE_THREAD_SYNONYMS: ArgSynonyms = {
  threadId: 'thread',
  thread_id: 'thread',
};

/** A `message_thread` call's arguments, or why they cannot be read. */
export function readMessageThreadArgs(
  args: Record<string, unknown>,
): ToolArgs<ThreadMessageSend> {
  const renamed = applyArgSynonyms(args, MESSAGE_THREAD_SYNONYMS);
  if (!renamed.ok) {
    return renamed;
  }
  return readToolArgs(ThreadMessageSendSchema.strict(), renamed.args);
}

/** The answer as the sender reads it: the JSON, then what it means. */
export function messageThreadResultText(answer: ThreadMessageAnswer): string {
  const said =
    answer.reason === undefined
      ? 'Do not wait for a reply: if that thread answers, it reaches you as a message of your own.'
      : `It ${threadMessageReasonWords(answer.reason)}.`;
  return `${JSON.stringify(answer)}\n${said}`;
}
