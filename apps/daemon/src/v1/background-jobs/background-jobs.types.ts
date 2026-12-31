import { isAbsolute } from 'node:path';

import type { Observable } from 'rxjs';
import { z } from 'zod';

import { AgentKindSchema } from '../runs/runs.types';

/** Every kind of work geniro does in the background on the user's behalf. */
export const BACKGROUND_JOB_KINDS = ['lessons'] as const;
export type BackgroundJobKind = (typeof BACKGROUND_JOB_KINDS)[number];

export const BACKGROUND_JOB_STATUSES = [
  'queued',
  'running',
  'done',
  'failed',
] as const;
export type BackgroundJobStatus = (typeof BACKGROUND_JOB_STATUSES)[number];

/** What a job works on: the chat itself, or the second look at what it found. */
export const BACKGROUND_JOB_STEPS = ['read', 'check'] as const;

export const BACKGROUND_JOBS_PAGE_DEFAULT = 20;
export const BACKGROUND_JOBS_PAGE_MAX = 100;
/** How long a job that failed for good is still named on top of the list. */
export const BACKGROUND_FAILED_SHOWN_MS = 24 * 60 * 60_000;
export const BACKGROUND_RUN_MAX = 500;
export const BACKGROUND_ALLOWANCES_MAX = 100;

const ConfigDirSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine((path) => isAbsolute(path), 'must be an absolute path')
  .nullable();

export const BackgroundAccountSchema = z
  .object({
    agentKind: AgentKindSchema,
    configDir: ConfigDirSchema.describe(
      "The account's config folder, null for the CLI's default login",
    ),
  })
  .meta({ id: 'BackgroundAccount' });
export type BackgroundAccount = z.infer<typeof BackgroundAccountSchema>;

/** The CLI, model and account a background request runs as. */
export const BackgroundModelChoiceSchema = z
  .object({
    agentKind: AgentKindSchema,
    model: z.string().min(1).max(200).nullable(),
    effort: z.string().min(1).max(50).nullable(),
    contextWindow: z.string().min(1).max(50).nullable(),
    modelParameters: z.record(z.string().max(100), z.string().max(200)),
    configDir: ConfigDirSchema,
  })
  .meta({ id: 'BackgroundModelChoice' });
export type BackgroundModelChoice = z.infer<typeof BackgroundModelChoiceSchema>;

export const BACKGROUND_HOLD_CAUSES = [
  'limit',
  'near_limit',
  'signed_out',
] as const;
export const BACKGROUND_LIMIT_WINDOWS = ['session', 'weekly'] as const;
export type BackgroundLimitWindow = (typeof BACKGROUND_LIMIT_WINDOWS)[number];

const LimitWindowSchema = z
  .enum(BACKGROUND_LIMIT_WINDOWS)
  .nullable()
  .describe('Which allowance; null when the CLI did not say');

/** Why requests on one account wait. */
export const BackgroundHoldSchema = z
  .object({
    account: BackgroundAccountSchema,
    cause: z.enum(BACKGROUND_HOLD_CAUSES),
    window: LimitWindowSchema,
    usedPercent: z.number().nullable(),
    resetsAt: z
      .string()
      .nullable()
      .describe('When the allowance opens again; null when nobody said'),
  })
  .meta({ id: 'BackgroundHold' });
export type BackgroundHold = z.infer<typeof BackgroundHoldSchema>;

export const BackgroundJobLessonsSchema = z
  .object({
    saved: z
      .number()
      .int()
      .min(0)
      .describe('Lessons saved into memory, active and found by agents'),
    waiting: z
      .number()
      .int()
      .min(0)
      .describe(
        'Lessons that wait for the user: proposed, a failed check, or saved into memory pending review',
      ),
    dropped: z
      .number()
      .int()
      .min(0)
      .describe('Lessons the check dropped or that memory already held'),
    notSaved: z
      .number()
      .int()
      .min(0)
      .describe(
        'Lessons the user rejected or took back, or that failed to save',
      ),
  })
  .meta({ id: 'BackgroundJobLessons' });
export type BackgroundJobLessons = z.infer<typeof BackgroundJobLessonsSchema>;

export const BackgroundJobSchema = z
  .object({
    id: z.string(),
    kind: z.enum(BACKGROUND_JOB_KINDS),
    status: z.enum(BACKGROUND_JOB_STATUSES),
    phase: z
      .string()
      .nullable()
      .describe('What a running job is doing now, in the kind’s own words'),
    step: z
      .enum(BACKGROUND_JOB_STEPS)
      .describe('Which part of the job runs, waits or failed'),
    account: BackgroundAccountSchema.nullable().describe(
      'The account it runs, waits or failed on; null when that is not settled yet, and for a job that is done',
    ),
    wait: BackgroundHoldSchema.nullable().describe(
      'What a queued job waits for before it is tried again',
    ),
    runId: z
      .string()
      .nullable()
      .describe('The thread the job works for, which a press opens'),
    title: z.string().nullable().describe('That thread’s title'),
    startedAt: z.string(),
    endedAt: z.string().nullable(),
    model: z.string().nullable(),
    costUsd: z
      .number()
      .nullable()
      .describe('What the job cost; null when nothing reported a cost'),
    durationMs: z
      .number()
      .nullable()
      .describe('How long the job worked; null when nothing reported a time'),
    error: z.string().nullable().describe('Why a failed job failed'),
    lessons: BackgroundJobLessonsSchema.nullable().describe(
      'What a finished lessons job filed; null for another kind or one not finished',
    ),
  })
  .meta({ id: 'BackgroundJob' });
export type BackgroundJob = z.infer<typeof BackgroundJobSchema>;

export const BackgroundJobListQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(BACKGROUND_JOBS_PAGE_MAX)
    .default(BACKGROUND_JOBS_PAGE_DEFAULT),
  before: z
    .string()
    .max(400)
    .optional()
    .describe('The `nextBefore` of the previous page'),
});
export type BackgroundJobListQuery = z.infer<
  typeof BackgroundJobListQuerySchema
>;

/** One account whose limit or lapsed sign-in stops background requests, and what waits for it. */
export const BackgroundHoldGroupSchema = z
  .object({
    hold: BackgroundHoldSchema,
    jobIds: z.array(z.string()).describe('The active jobs that wait for it'),
    suggestedReplies: z
      .boolean()
      .describe('Suggested replies stand still for it too'),
    standsIn: z
      .boolean()
      .describe('The user put this account in the place of another one'),
  })
  .meta({ id: 'BackgroundHoldGroup' });
export type BackgroundHoldGroup = z.infer<typeof BackgroundHoldGroupSchema>;

/** The account the user chose in place of a held one, for later requests. */
export const BackgroundStandInSchema = z
  .object({
    account: BackgroundAccountSchema.describe('The account it stands in for'),
    choice: BackgroundModelChoiceSchema,
    until: z
      .string()
      .nullable()
      .describe('When it ends; null: once the account is signed in again'),
  })
  .meta({ id: 'BackgroundStandIn' });
export type BackgroundStandIn = z.infer<typeof BackgroundStandInSchema>;

export const BackgroundJobListSchema = z
  .object({
    active: z
      .array(BackgroundJobSchema)
      .describe('Every queued and running job, running first'),
    finished: z
      .array(BackgroundJobSchema)
      .describe('One page of finished jobs, newest first'),
    failed: z
      .array(BackgroundJobSchema)
      .describe('Every job that failed for good in the last day, newest first'),
    holds: z
      .array(BackgroundHoldGroupSchema)
      .describe('Accounts that stop requests, one entry an account'),
    standIns: z.array(BackgroundStandInSchema),
    nextBefore: z
      .string()
      .nullable()
      .describe(
        'The cursor of the next page of finished jobs; null at the end',
      ),
    running: z
      .number()
      .int()
      .min(0)
      .describe(
        'How many jobs are queued or running, those waiting for an account left out',
      ),
  })
  .meta({ id: 'BackgroundJobList' });
export type BackgroundJobList = z.infer<typeof BackgroundJobListSchema>;

/** Run these jobs now as `choice`, and say whether later requests of `later.account` follow it. */
export const RunBackgroundJobsSchema = z.strictObject({
  jobIds: z.array(z.string().min(1).max(200)).max(BACKGROUND_RUN_MAX),
  choice: BackgroundModelChoiceSchema,
  later: z
    .strictObject({ account: BackgroundAccountSchema, on: z.boolean() })
    .nullable()
    .describe(
      'Whether the choice stands in for this account until its limit resets; null leaves that as it is',
    ),
});
export type RunBackgroundJobs = z.infer<typeof RunBackgroundJobsSchema>;

export const BackgroundJobsRunSchema = z.object({
  queued: z.number().int().min(0),
  skipped: z
    .number()
    .int()
    .min(0)
    .describe('Jobs that already run, finished or are gone'),
});
export type BackgroundJobsRun = z.infer<typeof BackgroundJobsRunSchema>;

export const BackgroundAllowancesQuerySchema = z.strictObject({
  accounts: z.array(BackgroundAccountSchema).max(BACKGROUND_ALLOWANCES_MAX),
  model: z.string().min(1).max(200).nullable(),
});
export type BackgroundAllowancesQuery = z.infer<
  typeof BackgroundAllowancesQuerySchema
>;

export const BackgroundAllowanceSchema = z
  .object({
    account: BackgroundAccountSchema,
    signedOut: z.boolean(),
    usedPercent: z
      .number()
      .nullable()
      .describe('Of its fullest allowance; null when nobody has read it'),
    window: LimitWindowSchema,
    resetsAt: z.string().nullable(),
  })
  .meta({ id: 'BackgroundAllowance' });
export type BackgroundAllowance = z.infer<typeof BackgroundAllowanceSchema>;

export const BackgroundAllowancesSchema = z.object({
  allowances: z
    .array(BackgroundAllowanceSchema)
    .describe('One an account, in the order asked'),
});

/**
 * A `background_jobs_changed` broadcast: a job of this kind started, moved or
 * ended, or an account that holds or stands in did.
 *
 * TWIN PARSER: apps/ui/src/renderer/daemon-client.ts `parseBackgroundJobsChanged`.
 */
export interface BackgroundJobsChangedEvent {
  kind: BackgroundJobKind | 'accounts';
}

/**
 * One kind of background work, as the registry reads it. `finished` answers
 * up to `limit` jobs started no later than `notAfter`, newest first; the
 * registry cuts the page and its cursor across every source.
 */
export interface BackgroundJobSource {
  readonly kind: BackgroundJobKind;
  active(): Promise<BackgroundJob[]>;
  finished(page: {
    notAfter: Date | null;
    limit: number;
  }): Promise<BackgroundJob[]>;
  failedSince(since: Date): Promise<BackgroundJob[]>;
  /** Put a waiting or failed job back in the queue as `choice`; false when there is nothing to run. */
  run(jobId: string, choice: BackgroundModelChoice): Promise<boolean>;
  changes(): Observable<unknown>;
}
