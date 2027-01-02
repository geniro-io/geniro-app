import type { z } from 'zod';

import {
  AgentAskActionSchema,
  AnswerMessageSchema,
  RunOutcomeAcceptanceSchema,
  THREAD_NEEDS_YOU_MAX,
  THREAD_OUTCOME_SUMMARY_MAX,
  ThreadOutcomeKindSchema,
} from '../../../agents/chat.types';
import { enumChoices } from '../../code-mode/api-catalog';
import type { McpToolIndexHint } from '../../mcp.types';
import {
  OUTCOME_SUMMARY_MAX,
  RecordOutcomeArgsSchema,
  ThreadOutcomeArgsSchema,
} from './record-outcome.reader';

/** The two records' own required keys; `answer` is named above the index. */
export function recordOutcomeIndexHint(): McpToolIndexHint {
  const required = ({ shape }: z.ZodObject): string =>
    Object.entries<z.ZodType>(shape)
      .filter(([, field]) => !field.safeParse(undefined).success)
      .map(([key]) =>
        key === 'acceptance'
          ? `${key}: ${enumChoices(RunOutcomeAcceptanceSchema.options)}`
          : key,
      )
      .join(', ');
  return {
    input: [ThreadOutcomeArgsSchema, RecordOutcomeArgsSchema]
      .map((form) => `{${required(form)}}`)
      .join(' | '),
  };
}

/** `record_outcome`'s arguments. */
export function recordOutcomeSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      answer: {
        type: 'string',
        enum: [...AnswerMessageSchema.options],
        description:
          'Which message of yours is the answer the user asked for: "final", the one you end this turn with, or "previous", the last one you wrote before this call. Send it alone, or with any other fields.',
      },
      reply_to: {
        type: 'string',
        description:
          'With `answer` only: the text a message of the user from the Manager gives for it, when the marked message is the answer to that one. Never for an acknowledgement or a progress report.',
      },
      outcome: {
        type: 'string',
        enum: [...ThreadOutcomeKindSchema.options],
        description:
          'How the whole thread ended: success, partial, failed or abandoned. With outcome, include summary and needs_you. Omit main_page unless this thread published an artifact to open first. Never send it with the pull request fields.',
      },
      pr_number: {
        type: 'integer',
        minimum: 1,
        description: 'The pull request or merge request number.',
      },
      pr_url: {
        type: 'string',
        description:
          "The pull request's or merge request's URL (https://github.com/<owner>/<repo>/pull/<number>, or https://<host>/<path>/-/merge_requests/<number> on GitLab); it must name the same number.",
      },
      draft: {
        type: 'boolean',
        description: 'Whether the pull request is still a draft.',
      },
      review_rounds: {
        type: 'integer',
        minimum: 0,
        description:
          'Reviews of this pull request run after it was built — full or light. Leave it out when you do not know the number.',
      },
      acceptance: {
        type: 'string',
        enum: [...RunOutcomeAcceptanceSchema.options],
        description:
          "The user's verdict on the change: accepted, changes_requested, not_yet, or not_needed.",
      },
      summary: {
        type: 'string',
        maxLength: Math.max(OUTCOME_SUMMARY_MAX, THREAD_OUTCOME_SUMMARY_MAX),
        description:
          'One to three sentences a person reads on the outcome. Required with `outcome`: what was done and what is left. Optional for a pull request: what the change does, what the user asked to change, or what is still open before acceptance.',
      },
      needs_you: {
        type: 'string',
        maxLength: THREAD_NEEDS_YOU_MAX,
        description:
          'With `outcome` only: one plain sentence saying what the user must decide or do next ("Decide whether to merge PR #412."), or an empty string when nothing is needed from them.',
      },
      action: {
        type: 'string',
        enum: [...AgentAskActionSchema.options],
        description:
          'With `needs_you` only: "check" when it asks to look at or try something, "merge" when it asks to merge the pull request. Omit it for a plain decision.',
      },
      main_page: {
        type: 'string',
        description:
          'With `outcome` only, and only when this thread published a page the user should open first: its artifact_id. Omit it otherwise.',
      },
    },
  };
}
