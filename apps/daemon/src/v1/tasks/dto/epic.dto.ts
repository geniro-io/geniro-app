import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  AgentOptionsSchema,
  commitShaSchema,
  CustomInstructionsSchema,
  ReplyLanguageSchema,
} from '../../agents/chat.types';
import { EPIC_NOTE_MAX, EpicWireSchema } from '../epics.types';
import { EpicPhaseSchema } from '../tasks.types';

export class EpicDto extends createZodDto(EpicWireSchema) {}

export class DueEpicChecksQueryDto extends createZodDto(
  z.object({ projectId: z.string().min(1) }),
) {}
export class DueEpicChecksDto extends createZodDto(
  z.object({
    epicIds: z
      .array(z.string())
      .describe(
        'Epics whose tasks are all closed and that the armed autopilot may check as a whole now',
      ),
  }),
) {}

export class EpicOfThreadQueryDto extends createZodDto(
  z.object({
    runId: z.string().min(1),
    flagSeq: z.coerce
      .number()
      .int()
      .describe('The flag the thread stands with (`UserFlag.seq`)'),
  }),
) {}
export class EpicOfThreadDto extends createZodDto(
  z.object({
    epic: z
      .object({
        id: z.string(),
        projectId: z.string(),
        title: z.string(),
        phase: EpicPhaseSchema,
      })
      .nullable()
      .describe(
        'The open epic whose plan or finished check that flag asks the user about; null when it asks about none',
      ),
  }),
) {}

/** A request with no body approves without starting anything. */
export const approveEpicPlanSchema = z
  .object({
    start: z
      .boolean()
      .optional()
      .describe(
        'Queue the new tasks, and those the plan keeps that wait, where the autopilot takes work; absent or false, the new ones wait in a column nothing starts from',
      ),
  })
  .default({});
export class ApproveEpicPlanDto extends createZodDto(approveEpicPlanSchema) {}

export const declineEpicPlanSchema = z.object({
  answer: z
    .string()
    .trim()
    .max(EPIC_NOTE_MAX)
    .optional()
    .describe('What should change, sent into the thread that made the plan'),
});
export class DeclineEpicPlanDto extends createZodDto(declineEpicPlanSchema) {}

export const startEpicRunSchema = z.object({
  kind: z
    .enum(['plan', 'check'])
    .describe('Plan the epic, or check it as a whole'),
  startedBy: z.enum(['user', 'autopilot']).optional(),
  worktree: z
    .string()
    .regex(/^check-[0-9a-f-]{36}$/)
    .optional()
    .describe(
      'The id main cut this check’s own worktree under; absent, it works in the project’s folder',
    ),
  folder: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The folder that worktree was cut from: refused once the epic’s own folder, or else its project’s, is another',
    ),
  startSha: commitShaSchema.optional(),
  startDirty: z.boolean().optional(),
  customInstructions: CustomInstructionsSchema.optional(),
  replyLanguage: ReplyLanguageSchema.optional(),
  agentOptions: AgentOptionsSchema.optional(),
});
export class StartEpicRunDto extends createZodDto(startEpicRunSchema) {}
