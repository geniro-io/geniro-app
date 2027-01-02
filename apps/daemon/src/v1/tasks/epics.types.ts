import { z } from 'zod';

import { AgentKindSchema } from '../runs/runs.types';
import {
  type EpicPhase,
  TASK_DESCRIPTION_MAX,
  TASK_LABEL_MAX,
  TASK_LABELS_MAX,
  TASK_TITLE_MAX,
  TaskTypeSchema,
} from './tasks.types';

/** How many open tasks one epic's plan may hold: it has to be readable on a phone before it is approved. */
export const EPIC_OPEN_TASKS_MAX = 20;
/** How many tasks a plan may name in all, closed ones it keeps included. */
export const EPIC_PLAN_ITEMS_MAX = 100;
export const EPIC_CRITERIA_MAX = 20;
export const EPIC_CRITERION_MAX = 400;
export const EPIC_NOTE_MAX = 2_000;
export const EPIC_EVIDENCE_MAX = 2_000;
/** How much of earlier tasks' notes a task's brief carries. */
export const EPIC_NOTES_IN_BRIEF_MAX = 6_000;

export type EpicPlanState = 'proposed' | 'approved' | 'declined' | 'replaced';
export type EpicCheckState =
  'queued' | 'running' | 'finished' | 'failed' | 'superseded';

export const EpicPlanTaskTypeSchema = TaskTypeSchema.exclude(['epic']).meta({
  id: 'EpicPlanTaskType',
});

/** One line of a plan: a task to create, or one the epic already holds. */
export const EpicPlanItemSchema = z
  .object({
    key: z
      .string()
      .describe(
        'What waitsFor names it by: the task id, or the ref of a new one',
      ),
    taskId: z
      .string()
      .nullable()
      .describe('The task it already is; null for one the approval creates'),
    number: z.number().int().nullable(),
    type: EpicPlanTaskTypeSchema,
    title: z.string(),
    description: z.string().nullable(),
    labels: z.array(z.string()),
    waitsFor: z.array(z.string()).describe('Keys of the lines it waits for'),
    teamSlug: z
      .string()
      .nullable()
      .describe(
        'The team that works on it; with no agent named either, the initiative’s or the project’s does',
      ),
    agentId: z.string().nullable().describe('The saved agent that does'),
    agentKind: AgentKindSchema.nullable().describe('The CLI that does'),
    changed: z
      .boolean()
      .describe('Whether the approval changes what an existing task waits for'),
  })
  .meta({ id: 'EpicPlanItem' });
export type EpicPlanItem = z.infer<typeof EpicPlanItemSchema>;

export const EpicPlanWireSchema = z
  .object({
    revision: z.number().int(),
    state: z.enum(['proposed', 'approved', 'declined', 'replaced']),
    change: z.boolean().describe('Whether a plan was approved before this one'),
    note: z.string().nullable(),
    doneWhen: z.array(z.string()),
    items: z.array(EpicPlanItemSchema),
    waiting: z
      .object({ backlog: z.number().int(), todo: z.number().int() })
      .describe(
        'How many of the tasks the plan keeps stand now in each column a task waits in; a start queues those nothing starts',
      ),
    cancels: z
      .array(
        z
          .object({
            id: z.string(),
            number: z.number().int().nullable(),
            title: z.string(),
          })
          .meta({ id: 'EpicPlanCancel' }),
      )
      .describe('The open tasks the approval cancels'),
    runId: z.string().nullable().describe('The thread that proposed it'),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'EpicPlan' });
export type EpicPlanWire = z.infer<typeof EpicPlanWireSchema>;

export const EpicVerdictSchema = z
  .enum(['met', 'not_met', 'not_checked'])
  .meta({ id: 'EpicVerdict' });

/** The answer to one condition, by its place in the list. */
export const EpicCheckResultSchema = z.object({
  criterion: z
    .number()
    .int()
    .min(1)
    .describe(
      'The number of the condition in the list you were given: 1 for the first, 2 for the next. Never its text, never counted from 0',
    ),
  verdict: EpicVerdictSchema,
  evidence: z.string().trim().max(EPIC_EVIDENCE_MAX),
});
export type EpicCheckResult = z.infer<typeof EpicCheckResultSchema>;

export const EpicCriterionSchema = z
  .object({
    text: z.string(),
    verdict: EpicVerdictSchema.nullable().describe('Null before a check'),
    evidence: z.string().nullable(),
  })
  .meta({ id: 'EpicCriterion' });

/** Backs a response DTO as its root, so it carries no `.meta({ id })`. */
export const EpicWireSchema = z.object({
  taskId: z.string(),
  revision: z
    .number()
    .int()
    .describe('The approved revision a change is based on; 0 before one'),
  doneWhen: z.array(EpicCriterionSchema),
  proposal: EpicPlanWireSchema.nullable(),
  lastDeclined: z
    .string()
    .nullable()
    .describe('What the user answered to the last plan they sent back'),
  check: z
    .object({
      state: z.enum(['queued', 'running', 'finished', 'failed', 'superseded']),
      runId: z.string().nullable(),
      commit: z.string().nullable(),
      finishedAt: z.iso.datetime().nullable(),
    })
    .meta({ id: 'EpicCheck' })
    .nullable(),
});
export type EpicWire = z.infer<typeof EpicWireSchema>;

export const HOST_PLAN_EPIC_REF_MAX = 40;

/** `plan_epic`'s arguments. */
export const PlanEpicArgsSchema = z.object({
  epic: z
    .string()
    .trim()
    .min(1)
    .describe('The initiative: its key (WEB-40) or id'),
  base_revision: z
    .number()
    .int()
    .min(0)
    .describe(
      'The approved revision your plan starts from, from get_task: 0 for an initiative with no approved plan',
    ),
  note: z
    .string()
    .trim()
    .max(EPIC_NOTE_MAX)
    .optional()
    .describe('Why the plan is so, or what was found that changes it'),
  done_when: z
    .array(z.string().trim().min(1).max(EPIC_CRITERION_MAX))
    .max(EPIC_CRITERIA_MAX)
    .optional()
    .describe(
      'The conditions a fresh agent checks once every task is closed, each something a person could see. Omit in a change to keep them',
    ),
  tasks: z
    .array(
      z.object({
        task: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe(
            'A task the initiative already holds, by key or id: it stays',
          ),
        ref: z
          .string()
          .trim()
          .min(1)
          .max(HOST_PLAN_EPIC_REF_MAX)
          .optional()
          .describe('Your own short name for a new task, for waits_for'),
        type: EpicPlanTaskTypeSchema.optional().describe(
          'Required for a new task',
        ),
        title: z.string().trim().min(1).max(TASK_TITLE_MAX).optional(),
        description: z.string().trim().max(TASK_DESCRIPTION_MAX).optional(),
        labels: z
          .array(z.string().trim().min(1).max(TASK_LABEL_MAX))
          .max(TASK_LABELS_MAX)
          .optional(),
        waits_for: z
          .array(z.string().trim().min(1))
          .max(EPIC_OPEN_TASKS_MAX)
          .optional()
          .describe(
            'The tasks that must close first: keys, ids or refs of this plan. Omit for none; for an existing task, omit to leave as is',
          ),
        works_on_it: z
          .string()
          .trim()
          .min(1)
          .nullable()
          .optional()
          .describe(
            'Who works on it, only when it differs from the initiative’s or the project’s: a team’s slug, a saved agent’s id or a CLI, as board_vocabulary lists them; null or omitted takes the initiative’s, else the project’s',
          ),
      }),
    )
    .min(1)
    .max(EPIC_PLAN_ITEMS_MAX)
    .describe(
      'EVERY task the initiative should hold, in the order to do them: an open task you leave out is canceled when the user approves',
    ),
});
export type PlanEpicArgs = z.infer<typeof PlanEpicArgsSchema>;

/** `report_epic_check`'s arguments. */
export const ReportEpicCheckArgsSchema = z.object({
  epic: z
    .string()
    .trim()
    .min(1)
    .describe('The initiative: its key (WEB-40) or id'),
  results: z
    .array(EpicCheckResultSchema)
    .min(1)
    .max(EPIC_CRITERIA_MAX)
    .describe(
      'One answer per condition: its number in the list you were given, `met`, `not_met` or `not_checked`, and what you saw',
    ),
});
export type ReportEpicCheckArgs = z.infer<typeof ReportEpicCheckArgsSchema>;

/** The epic a thread asks the user about. */
export interface EpicOfThread {
  id: string;
  projectId: string;
  title: string;
  phase: EpicPhase;
}

/** What an epic tool answers: the outcome as data, or a refusal by code. */
export type EpicToolAnswer =
  | {
      status: 'proposed';
      revision: number;
      adds: number;
      cancels: number;
      changes: number;
    }
  | { status: 'reported'; unmet: number; unchecked: number }
  | { status: 'refused'; code: string; reason: string }
  | { status: 'failed'; reason: string };
