import type { TaskAttachAnswer } from '../../../agents/chat.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import {
  type AttachTaskArgs,
  AttachTaskArgsSchema,
} from './attach-task.schema';

/** An `attach_task` call's arguments, or why they cannot be read. */
export function readAttachTaskArgs(
  args: Record<string, unknown>,
): ToolArgs<AttachTaskArgs> {
  return readToolArgs(AttachTaskArgsSchema, args);
}

/** The answer as the agent reads it: what changed, then the brief when it is the caller's. */
export function attachTaskResultText(answer: TaskAttachAnswer): string {
  const card = cardName(answer.key, answer.title);
  const lines = [
    `Linked ${card} to ${answer.delivery === 'answer' ? 'this thread' : 'the thread'}.`,
    answer.from === answer.to
      ? `It stays in ${answer.to}.`
      : `It moved from ${answer.from} to ${answer.to}.`,
    answer.branch === null
      ? 'No branch was recorded on the card (the folder is on its default branch, or has none).'
      : `Branch recorded on the card: ${answer.branch}.`,
  ];
  if (answer.otherCardWorktree !== null) {
    lines.push(
      `Warning: the thread works in another card's worktree (${answer.otherCardWorktree}); what it commits there lands on that card's branch.`,
    );
  }
  lines.push(deliveryLine(answer));
  return answer.delivery === 'answer' && answer.brief !== null
    ? `${lines.join('\n')}\n\n${answer.brief}`
    : lines.join('\n');
}

export function cardName(key: string | null, title: string): string {
  return key === null ? `the card "${title}"` : `${key} "${title}"`;
}

function deliveryLine(answer: TaskAttachAnswer): string {
  switch (answer.delivery) {
    case 'answer':
      return "The card's brief follows. Work it in this thread, and write the card's report with update_task when you finish.";
    case 'joined':
      return "The card's brief was added to the thread's running turn.";
    case 'not_delivered':
      return 'The thread is not working right now and was not woken: it learns of the card on its next turn.';
  }
}
