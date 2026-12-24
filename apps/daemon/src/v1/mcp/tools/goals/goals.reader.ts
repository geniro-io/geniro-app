import { z } from 'zod';

import {
  applyArgSynonyms,
  type ArgSynonyms,
} from '../../../../utils/tool-arg-synonyms';
import {
  GOAL_EVIDENCE_MAX,
  GOAL_HIDDEN_TEXT,
  GOAL_TEXT_MAX,
  GoalClosingStatusSchema,
  type GoalDraft,
  GOALS_PER_RUN,
  GoalSourceSchema,
  type GoalsWriteOutcome,
  type RunGoal,
} from '../../../agents/chat.types';
import { hasHiddenText } from '../../../agents/utils/hidden-text';
import { readToolArgs } from '../tool-args';

export const GOAL_SYNONYMS: ArgSynonyms = { title: 'text' };

/** `record_outcome`'s word for how something ended, taken on `complete`. */
export const GOAL_ENDING_SYNONYMS: ArgSynonyms = { outcome: 'status' };

export const GOAL_ACTIONS = [
  'list',
  'set',
  'add',
  'update',
  'remove',
  'complete',
  'reopen',
] as const;

const NEW_GOALS = [{ text: 'The migration is shipped', source: 'agent' }];

const GOALS_EXAMPLES: Readonly<
  Record<(typeof GOAL_ACTIONS)[number], Record<string, unknown>>
> = {
  list: { action: 'list' },
  set: { action: 'set', goals: NEW_GOALS },
  add: { action: 'add', goals: NEW_GOALS },
  update: { action: 'update', id: 'g1', text: 'The migration is shipped' },
  remove: { action: 'remove', id: 'g1' },
  reopen: { action: 'reopen', id: 'g1' },
  complete: {
    action: 'complete',
    id: 'g1',
    status: 'achieved',
    evidence: 'the failing spec passes: pnpm test:unit',
  },
};

/** A correct call for the action the refused one tried, or none when it named no action. */
function goalsExampleFor(args: Record<string, unknown>): string | undefined {
  const action = z.enum(GOAL_ACTIONS).safeParse(args.action);
  return action.success
    ? JSON.stringify(GOALS_EXAMPLES[action.data])
    : undefined;
}

const GoalTextSchema = z
  .string()
  .trim()
  .min(1, 'a goal text is empty')
  .max(
    GOAL_TEXT_MAX,
    `a goal is over ${GOAL_TEXT_MAX} characters — state the outcome, not the plan`,
  )
  .refine((text) => !hasHiddenText(text, false), `a goal ${GOAL_HIDDEN_TEXT}`);

export const GoalsArgsSchema = z
  .object({
    action: z.enum(GOAL_ACTIONS),
    goals: z
      .array(
        z
          .object({
            text: GoalTextSchema,
            source: GoalSourceSchema.default('agent'),
          })
          .strict(),
      )
      .min(1)
      .max(GOALS_PER_RUN)
      .optional(),
    id: z.string().trim().min(1).optional(),
    text: GoalTextSchema.optional(),
    status: GoalClosingStatusSchema.optional(),
    evidence: z
      .string()
      .trim()
      .max(
        GOAL_EVIDENCE_MAX,
        `evidence is over ${GOAL_EVIDENCE_MAX} characters — point to where the proof lives`,
      )
      .refine(
        (evidence) => !hasHiddenText(evidence, true),
        'evidence holds a control or format character',
      )
      .optional(),
  })
  .strict();

export type GoalsCall =
  | { action: 'list' }
  | { action: 'set' | 'add'; goals: GoalDraft[]; unsourced?: string[] }
  | { action: 'update'; id: string; text: string }
  | { action: 'remove' | 'reopen'; id: string }
  | {
      action: 'complete';
      id: string;
      status: z.infer<typeof GoalClosingStatusSchema>;
      evidence: string;
    };

/** The call's synonyms, each goal's included, read as the names they stand for. Never throws. */
function withGoalSynonyms(
  args: Record<string, unknown>,
): { ok: true; args: Record<string, unknown> } | { ok: false; error: string } {
  const ending =
    args.action === 'complete'
      ? applyArgSynonyms(args, GOAL_ENDING_SYNONYMS, { showValues: true })
      : { ok: true as const, args };
  if (!ending.ok || !Array.isArray(ending.args.goals)) {
    return ending;
  }
  const goals: unknown[] = [];
  for (const goal of ending.args.goals as unknown[]) {
    if (typeof goal !== 'object' || goal === null || Array.isArray(goal)) {
      goals.push(goal);
      continue;
    }
    const renamed = applyArgSynonyms(
      goal as Record<string, unknown>,
      GOAL_SYNONYMS,
    );
    if (!renamed.ok) {
      return renamed;
    }
    const { source, ...rest } = renamed.args;
    goals.push(source === null ? rest : renamed.args);
  }
  return { ok: true, args: { ...ending.args, goals } };
}

/** The texts of the goals a write sent with no source, which is read as the agent's. */
function unsourcedTexts(sent: unknown): string[] {
  return (Array.isArray(sent) ? (sent as unknown[]) : []).flatMap((goal) =>
    typeof goal === 'object' &&
    goal !== null &&
    !('source' in goal) &&
    'text' in goal &&
    typeof goal.text === 'string'
      ? [goal.text.trim()]
      : [],
  );
}

/** The call, or what is wrong with it. Never throws. */
export function readGoals(
  args: Record<string, unknown>,
): GoalsCall | { error: string } {
  const renamed = withGoalSynonyms(args);
  if (!renamed.ok) {
    return { error: renamed.error };
  }
  const read = readToolArgs(GoalsArgsSchema, renamed.args, {
    example: goalsExampleFor,
  });
  if (!read.ok) {
    return { error: read.error };
  }
  const { action, goals, id, text, status, evidence } = read.query;
  switch (action) {
    case 'list':
      return { action };
    case 'set':
    case 'add': {
      if (goals === undefined) {
        return { error: `${action} needs "goals": [{ text, source }]` };
      }
      const unsourced = unsourcedTexts(renamed.args.goals);
      return unsourced.length === 0
        ? { action, goals }
        : { action, goals, unsourced };
    }
    case 'update':
      return id === undefined || text === undefined
        ? { error: 'update needs "id" and the new "text"' }
        : { action, id, text };
    case 'remove':
    case 'reopen':
      return id === undefined
        ? { error: `${action} needs "id"` }
        : { action, id };
    case 'complete':
      if (id === undefined || status === undefined) {
        return { error: 'complete needs "id" and "status"' };
      }
      if (evidence === undefined || evidence.length === 0) {
        return {
          error:
            'complete needs "evidence" for every status: what shows the goal was met, missed or why it was dropped — a test run, a command and its result, a link, a file',
        };
      }
      return { action, id, status, evidence };
  }
}

/** The goal list as the agent reads it back. */
export function goalsListText(
  goals: readonly RunGoal[],
  mayWrite = true,
): string {
  if (goals.length === 0) {
    return mayWrite
      ? 'This run has no goals yet. Record them with action "set".'
      : 'This run has no goals yet; its lead records them.';
  }
  const open = goals.filter((goal) => goal.status === 'open').length;
  return [
    `${goals.length} ${goals.length === 1 ? 'goal' : 'goals'}, ${open} open:`,
    ...goals.map(
      (goal) =>
        `- ${goal.id} [${goal.status}] ${goal.text}${goal.evidence === null ? '' : ` — evidence: ${goal.evidence}`}`,
    ),
  ].join('\n');
}

/** The refusal of a write from a team member that is not leading in its own turn. */
export function goalsLeadOnlyText(): string {
  return "Not changed: only the lead of this team run writes its goals, in its own conversation — `list` still reads them. Keep your own checklist in your CLI's task list, and tell whoever called you what a goal needs.";
}

/** Which written goals came with no source, and how to say one is the user's. */
function unsourcedLine(
  changed: readonly RunGoal[],
  unsourced: readonly string[],
): string {
  const ids = changed
    .filter((goal) => goal.source !== 'user' && unsourced.includes(goal.text))
    .map((goal) => goal.id);
  return ids.length === 0
    ? ''
    : `\nNo source was sent for ${ids.join(', ')}, so ${ids.length === 1 ? 'it is' : 'they are'} recorded as agent — a goal the user asked for in so many words is source "user".`;
}

/** The goals a `set` left on the list because the user wrote them or may have, which the agent must still close. */
function keptLine(kept: readonly RunGoal[]): string {
  return kept.length === 0
    ? ''
    : `\nKept ${kept.map((goal) => goal.id).join(', ')}, which the user wrote or may have written: meet ${kept.length === 1 ? 'it' : 'each'} too, and close it with evidence — as dropped, with the reason, when it no longer belongs to the task.`;
}

/** The receipt for a write. */
export function goalsResultText(
  action: GoalsCall['action'],
  outcome: GoalsWriteOutcome,
  unsourced: readonly string[] = [],
): { text: string; isError: boolean } {
  if (outcome.status === 'refused') {
    return {
      text: `Not changed (${outcome.code}): ${outcome.reason}.`,
      isError: true,
    };
  }
  if (outcome.status === 'unchanged') {
    return {
      text: `${outcome.reason}.\n${goalsListText(outcome.goals)}`,
      isError: false,
    };
  }
  const head =
    action === 'remove'
      ? 'Removed.'
      : action === 'complete'
        ? `Closed ${outcome.changed.map((goal) => `${goal.id} as ${goal.status}`).join(', ')}.`
        : action === 'reopen'
          ? `Reopened ${outcome.changed.map((goal) => goal.id).join(', ')}.`
          : `Saved ${outcome.changed.map((goal) => goal.id).join(', ')}.`;
  return {
    text: `${head}${unsourcedLine(outcome.changed, unsourced)}${keptLine(outcome.kept ?? [])}\n${goalsListText(outcome.goals)}`,
    isError: false,
  };
}
