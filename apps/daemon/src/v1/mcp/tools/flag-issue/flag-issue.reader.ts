import { z } from 'zod';

import {
  AGENT_FLAG_DETAIL_MAX,
  AGENT_FLAG_INSTRUCTION_CATEGORIES,
  AGENT_FLAG_MINUTES_MAX,
  AGENT_FLAG_SOURCE_REF_MAX,
  AGENT_FLAG_SUMMARY_MAX,
  AgentFlagCategorySchema,
  AgentFlagCostSchema,
  AgentFlagInstructionSourceSchema,
  type FlagIssueInput,
  type FlagIssueOutcome,
  hasControlCharacters,
} from '../../../agents/chat.types';
import type { HostSinkUnavailable } from '../../../agents/services/host-sink.broker';
import { FLAG_SOURCE_CLAIM_NOTE } from '../../../agents/utils/host-flag-issue';
import { readToolArgs } from '../tool-args';

export const FlagIssueArgsSchema = z
  .object({
    cost: AgentFlagCostSchema,
    category: AgentFlagCategorySchema,
    summary: z.string().trim().min(1, 'summary is empty'),
    detail: z.string().trim().optional(),
    minutesLost: z.number().int().min(1).max(AGENT_FLAG_MINUTES_MAX).optional(),
    instructionSource: AgentFlagInstructionSourceSchema.optional().describe(
      "For a flag about instructions: whose instruction text it concerns — user_file (the user's own instruction file), team, project, repo (the repository's own guide), host (geniro's system instructions), knowledge, or unknown. A source other than unknown needs sourceRef.",
    ),
    sourceRef: z
      .string()
      .trim()
      .optional()
      .describe(
        `Where that instruction lives, on one line of at most ${AGENT_FLAG_SOURCE_REF_MAX} characters: a file path, a team slug, a project name or a knowledge handle. Never the text of the instruction.`,
      ),
  })
  .strict();

/** The call's arguments, or what is wrong with them. Never throws. */
export function readFlagIssue(
  args: Record<string, unknown>,
): FlagIssueInput | { error: string } {
  const read = readToolArgs(FlagIssueArgsSchema, args);
  if (!read.ok) {
    return { error: read.error };
  }
  const { cost, category, summary, minutesLost } = read.query;
  const detail = read.query.detail || null;
  if (summary.length > AGENT_FLAG_SUMMARY_MAX) {
    return {
      error: `TOO_LONG: summary is over ${AGENT_FLAG_SUMMARY_MAX} characters`,
    };
  }
  if (detail !== null && detail.length > AGENT_FLAG_DETAIL_MAX) {
    return {
      error: `TOO_LONG: detail is over ${AGENT_FLAG_DETAIL_MAX} characters`,
    };
  }
  if (
    hasControlCharacters(summary) ||
    (detail !== null && hasControlCharacters(detail))
  ) {
    return {
      error: 'CONTROL_CHARACTERS: summary and detail must be plain text',
    };
  }
  if (cost === 'work' && minutesLost === undefined) {
    return {
      error:
        'MINUTES_REQUIRED: a flag that cost work says roughly how many minutes it cost (minutesLost)',
    };
  }
  const sourceRef = read.query.sourceRef || null;
  if (sourceRef !== null) {
    if (sourceRef.length > AGENT_FLAG_SOURCE_REF_MAX) {
      return {
        error: `TOO_LONG: sourceRef is over ${AGENT_FLAG_SOURCE_REF_MAX} characters — name where the instruction lives, never its text`,
      };
    }
    if (hasControlCharacters(sourceRef) || /[\t\r\n]/.test(sourceRef)) {
      return {
        error: 'CONTROL_CHARACTERS: sourceRef must be one plain line',
      };
    }
  }
  const named = read.query.instructionSource ?? null;
  const aboutInstructions =
    AGENT_FLAG_INSTRUCTION_CATEGORIES.includes(category);
  const keepsSource = aboutInstructions || named !== null;
  return {
    cost,
    category,
    summary,
    detail,
    minutesLost: minutesLost ?? null,
    instructionSource: !keepsSource
      ? null
      : named !== null && named !== 'unknown' && sourceRef !== null
        ? named
        : 'unknown',
    sourceRef: keepsSource ? sourceRef : null,
  };
}

/** The receipt for a call the broker answered. */
export function flagIssueResultText(
  outcome: FlagIssueOutcome | HostSinkUnavailable,
  sourceRef: string | null,
): string {
  if (outcome.status === 'unavailable') {
    return `Not recorded: ${outcome.reason}.`;
  }
  if (outcome.status === 'refused') {
    return `${outcome.code}: ${outcome.reason}.`;
  }
  const withoutRef =
    outcome.instructionSource === 'unknown' && sourceRef === null
      ? ' (a source counts only with a sourceRef)'
      : '';
  const source =
    outcome.instructionSource === null
      ? ''
      : ` Its instruction source is recorded as ${outcome.instructionSource}${withoutRef}. ${FLAG_SOURCE_CLAIM_NOTE}.`;
  return `Flag ${outcome.handle} recorded.${source} Every analysis of this thread reads it first. This conversation may raise ${outcome.flagsLeft} more.`;
}
