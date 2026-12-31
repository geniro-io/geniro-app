import { isAbsolute } from 'node:path';

import { z } from 'zod';

import {
  BackgroundHoldSchema,
  BackgroundStandInSchema,
} from '../background-jobs/background-jobs.types';
import { AgentKindSchema } from '../runs/runs.types';

/** What a model's guess came to; `chance` is its own number, null when it gave none. */
export type SuggestedReplyReading =
  | { status: 'ready'; text: string; chance: number }
  | { status: 'none'; reason: 'low_chance' | 'nothing'; chance: number | null };

/** Whose model writes: one the user named for every thread, the thread's own, or the light one of the thread's agent. */
export const SUGGESTED_REPLY_WRITERS = ['chosen', 'thread', 'light'] as const;

/**
 * The suggested replies settings Electron main pushes
 * (`PUT /v1/suggested-replies/config`). A null `writer`, or a chosen one that
 * names no model, writes nothing: Geniro never picks a model by itself.
 *
 * TWIN PARSER: `suggestedRepliesSchema` in `apps/ui/src/main/ipc-schemas.ts`.
 */
export const SuggestedRepliesConfigSchema = z.strictObject({
  enabled: z.boolean(),
  writer: z.enum(SUGGESTED_REPLY_WRITERS).nullable(),
  chosen: z
    .strictObject({
      agent: AgentKindSchema,
      model: z.string().min(1).max(200).nullable(),
      effort: z.string().min(1).max(50).nullable().default(null),
      modelParameters: z
        .record(z.string().max(100), z.string().max(200))
        .default({}),
      configDir: z
        .string()
        .min(1)
        .max(1024)
        .refine((path) => isAbsolute(path), 'must be an absolute path')
        .nullable(),
    })
    .nullable(),
});
export type SuggestedRepliesConfig = z.infer<
  typeof SuggestedRepliesConfigSchema
>;

/** The one agent, model, run settings and profile a request runs as; a null effort is the CLI's own. */
export interface SuggestedReplyWriter {
  agent: z.infer<typeof AgentKindSchema>;
  model: string;
  effort: string | null;
  modelParameters: Record<string, string>;
  configDir: string | null;
}

export const SUGGESTED_REPLIES_STATES = [
  'off',
  'ready',
  'no_model',
  'model_missing',
  'signed_out',
  'not_installed',
  'cannot_ask',
  'not_answering',
  'no_writer',
] as const;
export type SuggestedRepliesState = (typeof SUGGESTED_REPLIES_STATES)[number];

export const SuggestedRepliesStatusSchema = z.object({
  state: z
    .enum(SUGGESTED_REPLIES_STATES)
    .describe(
      'whether replies can be suggested, or why none is; `no_writer`: no CLI on this Mac answers a one-off question',
    ),
  needsUser: z
    .boolean()
    .describe('true when only the user can put it right, in Settings'),
  agent: AgentKindSchema.nullable().describe(
    'the agent the state is about, null when it is about none',
  ),
  model: z.string().nullable(),
  modelName: z
    .string()
    .nullable()
    .describe("what the agent's list calls the model, else its id"),
  hold: BackgroundHoldSchema.nullable().describe(
    'what the one model of every chat waits for: a limit until it resets, a lapsed sign-in until the account is back',
  ),
  standIn: BackgroundStandInSchema.nullable().describe(
    "the account that stands in for the chosen model's own",
  ),
});
export type SuggestedRepliesStatus = z.infer<
  typeof SuggestedRepliesStatusSchema
>;

export const SUGGESTED_REPLY_NONE_REASONS = [
  'off',
  'no_model',
  'model_missing',
  'signed_out',
  'not_installed',
  'cannot_ask',
  'not_answering',
  'dismissed',
  'working',
  'card_open',
  'failed',
  'stopped',
  'archived',
  'no_answer_yet',
  'foreign_run',
  'hidden_run',
  'unsupported_agent',
  'near_limit',
  'capped',
  'busy',
  'resting',
  'low_chance',
  'nothing',
] as const;
export type SuggestedReplyNoneReason =
  (typeof SUGGESTED_REPLY_NONE_REASONS)[number];

export const SuggestedReplySchema = z.object({
  status: z.enum(['ready', 'none']),
  id: z
    .string()
    .nullable()
    .describe('names a ready reply when its outcome is reported'),
  text: z.string().nullable(),
  reason: z
    .enum(SUGGESTED_REPLY_NONE_REASONS)
    .nullable()
    .describe('why there is none; a client draws every one of them alike'),
  afterSeq: z
    .number()
    .int()
    .nullable()
    .describe('the newest row of the thread this answers, when it was read'),
});
export type SuggestedReplyWire = z.infer<typeof SuggestedReplySchema>;

export const SUGGESTED_REPLY_OUTCOMES = [
  'shown',
  'used',
  'sent_as_is',
  'sent_edited',
  'dismissed',
] as const;
export type SuggestedReplyOutcome = (typeof SUGGESTED_REPLY_OUTCOMES)[number];

export const ReportSuggestedReplySchema = z.strictObject({
  outcome: z.enum(SUGGESTED_REPLY_OUTCOMES),
});

export const SuggestedReplyReportedSchema = z.object({
  counted: z
    .boolean()
    .describe(
      'false when the reply is no longer held, or this outcome of it was counted before',
    ),
});
export type SuggestedReplyReported = z.infer<
  typeof SuggestedReplyReportedSchema
>;

export const SUGGESTED_REPLY_FIGURES_DAYS = 30;

export const SuggestedReplyFiguresSchema = z.object({
  days: z.number().int(),
  written: z
    .number()
    .int()
    .describe('guesses the model wrote, most of them not sure enough to show'),
  shown: z.number().int(),
  used: z.number().int(),
  sentAsIs: z.number().int(),
  costUsd: z
    .number()
    .nullable()
    .describe('null when nothing priced was asked in these days'),
  estimatedCostUsd: z
    .number()
    .nullable()
    .describe('the part of costUsd geniro priced, not billed by a CLI'),
  resting: z
    .boolean()
    .describe(
      'true while fewer are asked for, the last ones having gone unused',
    ),
  unusedBeforeRest: z
    .number()
    .int()
    .describe('how many unused in a row make fewer be asked for'),
});
export type SuggestedReplyFigures = z.infer<typeof SuggestedReplyFiguresSchema>;
