import { z } from 'zod';

import { ChatApprovalModeSchema } from '../agents/chat.types';
import { RunPlaceSchema } from '../machines/machines.types';
import { AgentKindSchema } from '../runs/runs.types';

/**
 * How long after its time a fire may still start. Older than this when first
 * seen — Geniro was closed, or the Mac slept past it — and it is MISSED: the
 * user is told and starts it with Run now; nothing catches up by itself.
 */
export const SCHEDULE_MISSED_GRACE_MS = 10 * 60_000;

/** Failed runs in a row that pause a schedule, as the autopilot's breaker counts. */
export const SCHEDULE_FAILURE_PAUSE_THRESHOLD = 3;

/** How many of a schedule's chats stay; older finished and seen ones are archived. */
export const SCHEDULE_KEPT_CHATS = 5;

export const SCHEDULE_NAME_MAX_CHARS = 120;
export const SCHEDULE_PROMPT_MAX_CHARS = 20_000;

export const ScheduleRepeatKindSchema = z
  .enum(['once', 'daily', 'weekdays', 'weekly', 'hourly', 'manual'])
  .meta({ id: 'ScheduleRepeatKind' });
export type ScheduleRepeatKind = z.infer<typeof ScheduleRepeatKindSchema>;

const clockTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time as HH:MM');
const calendarDateSchema = z
  .string()
  .regex(z.regexes.date, 'a real calendar date as YYYY-MM-DD');

/**
 * When a schedule fires, in the Mac's local wall time. Flat rather than one
 * object per kind so every client reads one shape; which fields a kind needs is
 * checked when it is saved (`repeatProblem`).
 */
export const ScheduleRepeatSchema = z
  .object({
    kind: ScheduleRepeatKindSchema,
    time: clockTimeSchema
      .nullable()
      .describe(
        'HH:MM local; for hourly the first run, from which the step continues straight through midnight; null for manual',
      ),
    date: calendarDateSchema
      .nullable()
      .describe(
        "YYYY-MM-DD: a once's day, or the day an hourly series starts (today when left out)",
      ),
    weekday: z
      .number()
      .int()
      .min(0)
      .max(6)
      .nullable()
      .describe('0 = Sunday … 6 = Saturday, weekly only'),
    everyHours: z
      .number()
      .int()
      .min(1)
      .max(23)
      .nullable()
      .describe('hourly only'),
  })
  .meta({ id: 'ScheduleRepeat' });
export type ScheduleRepeat = z.infer<typeof ScheduleRepeatSchema>;

/**
 * Who runs a schedule. Nobody named means the project's default, read at
 * each fire. The settings after them are a bare CLI's alone.
 */
export const ScheduleTargetSchema = z
  .object({
    agentKind: AgentKindSchema.nullable(),
    teamSlug: z.string().min(1).nullable(),
    agentId: z.string().min(1).nullable().describe('A saved agent'),
    model: z.string().min(1).nullable(),
    effort: z.string().min(1).nullable(),
    contextWindow: z.string().min(1).nullable(),
    modelParameters: z.record(z.string(), z.string()),
    approval: ChatApprovalModeSchema.nullable(),
    configDir: z.string().min(1).nullable(),
    location: RunPlaceSchema.nullable().describe(
      "Where it runs: `mac`, or a server's `machine:<id>`; null is where its agent does, else its project",
    ),
  })
  .meta({ id: 'ScheduleTarget' });
export type ScheduleTarget = z.infer<typeof ScheduleTargetSchema>;

/** What a card showed the user of a schedule: their approval covers this and nothing newer. */
export interface ShownSchedule {
  projectId: string;
  prompt: string;
  target: ScheduleTarget;
}

/** A run now approved on a card, kept on its claimed fire until the fire starts. */
export interface ApprovedRun {
  name: string;
  shown: ShownSchedule | null;
  cards: { runId: string; requestId: string }[];
}

export const ScheduleFireStateSchema = z
  .enum(['claimed', 'started', 'skipped', 'missed', 'failed', 'done'])
  .meta({ id: 'ScheduleFireState' });
export type ScheduleFireState = z.infer<typeof ScheduleFireStateSchema>;

export const SchedulePausedReasonSchema = z
  .enum(['failures'])
  .meta({ id: 'SchedulePausedReason' });

export const ScheduleBusySchema = z
  .enum(['starting', 'working', 'waiting'])
  .meta({ id: 'ScheduleBusy' });
export type ScheduleBusy = z.infer<typeof ScheduleBusySchema>;

export const ScheduleWireSchema = z
  .object({
    id: z.string(),
    projectId: z.string(),
    name: z.string(),
    prompt: z.string(),
    target: ScheduleTargetSchema,
    repeat: ScheduleRepeatSchema,
    enabled: z.boolean(),
    pausedReason: SchedulePausedReasonSchema.nullable().describe(
      'Why the schedule switched itself off; null when the user did, or it is on',
    ),
    failureStreak: z.number().int(),
    nextFireAt: z.string().nullable(),
    missed: z
      .object({
        dueAt: z.string(),
        count: z.number().int(),
        reason: z
          .string()
          .nullable()
          .describe(
            'Why the run at `dueAt` was missed; null when no history row says',
          ),
        notifiedAt: z.string().nullable(),
      })
      .nullable()
      .describe(
        'Runs that came due and were not started, coalesced; cleared by the next run or a dismiss',
      ),
    pausedNotifiedAt: z.string().nullable(),
    lastRun: z
      .object({
        fireId: z.string(),
        runId: z.string().nullable(),
        state: ScheduleFireStateSchema,
        reason: z.string().nullable(),
        at: z.string(),
      })
      .nullable(),
    busy: ScheduleBusySchema.nullable().describe(
      'What holds Run now back: a fire on its way to its chat, the last chat still at work, or that chat waiting on the user; null when a new run may start',
    ),
    busyRun: z
      .object({ runId: z.string(), at: z.string() })
      .nullable()
      .describe(
        'The chat a working or waiting `busy` is about and when its run was due, which `lastRun` stops naming once a later fire is skipped; null otherwise',
      ),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .meta({ id: 'Schedule' });
export type ScheduleWire = z.infer<typeof ScheduleWireSchema>;

export const ScheduleFireWireSchema = z
  .object({
    id: z.string(),
    scheduleId: z.string(),
    dueAt: z.string(),
    state: ScheduleFireStateSchema,
    reason: z.string().nullable(),
    detail: z
      .string()
      .nullable()
      .describe(
        'The technical text behind the reason, for a Details press; null when there is none',
      ),
    runId: z
      .string()
      .nullable()
      .describe(
        'The chat this fire opened; null when it opened none or the chat was deleted',
      ),
    chatDeleted: z
      .boolean()
      .describe('True when the fire opened a chat that was deleted since'),
    branch: z.string().nullable(),
    missedCount: z.number().int(),
    createdAt: z.string(),
  })
  .meta({ id: 'ScheduleFire' });
export type ScheduleFireWire = z.infer<typeof ScheduleFireWireSchema>;

/**
 * One fire Electron main starts: the folder its worktree is cut from and the
 * branch to name it, in the Mac's local time of the fire.
 *
 * TWIN PARSER: `DueFire` in `apps/ui/src/main/schedule-conductor.ts`, read
 * there without the generated client.
 */
export const DueScheduleFireSchema = z
  .object({
    fireId: z.string(),
    scheduleId: z.string(),
    scheduleName: z.string(),
    projectId: z.string(),
    folder: z.string(),
    dueAt: z.string(),
    branch: z.string(),
    elsewhere: z
      .boolean()
      .describe(
        'Whether its agent works on another machine, so no worktree is cut here',
      ),
  })
  .meta({ id: 'DueScheduleFire' });
export type DueScheduleFire = z.infer<typeof DueScheduleFireSchema>;

export const ScheduleChangeReasonSchema = z.enum([
  'saved',
  'deleted',
  'fired',
  'skipped',
  'missed',
  'paused',
  'settled',
  'busy',
]);
export type ScheduleChangeReason = z.infer<typeof ScheduleChangeReasonSchema>;

/**
 * TWIN PARSER: `parseSchedulesChanged` in `apps/ui/src/renderer/daemon-client.ts`.
 */
export interface SchedulesChangedEvent {
  scheduleId: string | null;
  reason: ScheduleChangeReason;
}

export const ScheduleNotifiedKindSchema = z.enum(['missed', 'paused']);
export type ScheduleNotifiedKind = z.infer<typeof ScheduleNotifiedKindSchema>;
