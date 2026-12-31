import { z } from 'zod';

import type { OutsideReplyAnswer } from '../../../agents/services/outside-reply.broker';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

const ANSWER_MAX_CHARS = 40_000;

export const PostReplyArgsSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .max(ANSWER_MAX_CHARS)
    .describe(
      'The answer in Markdown, standing on its own: whoever reads the thread sees nothing else of your work.',
    ),
});

export function readPostReplyArgs(
  args: Record<string, unknown>,
): ToolArgs<z.infer<typeof PostReplyArgsSchema>> {
  return readToolArgs(PostReplyArgsSchema.strict(), args);
}

export function postReplyResultText(answer: OutsideReplyAnswer): string {
  if (answer.status !== 'sent') {
    return `Not posted: ${answer.reason}.`;
  }
  return [
    `Posted in ${answer.place}. Do not repeat it in the last message of your turn, which is posted there too.`,
    ...(answer.asked.length === 0
      ? []
      : [
          'Since your last finished turn the user asked there:',
          ...answer.asked.map((text, index) => `${index + 1}. ${text}`),
          'Each needs its answer, here or in the last message of your turn. Do not end the turn while one has none, also when the work for it still runs.',
        ]),
  ].join('\n');
}
