import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  AgentOptionsSchema,
  commitShaSchema,
  CustomInstructionsSchema,
  ReplyLanguageSchema,
} from '../../agents/chat.types';
import { EPIC_NOTE_MAX, EpicWireSchema } from '../epics.types';

export class EpicDto extends createZodDto(EpicWireSchema) {}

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
  startSha: commitShaSchema.optional(),
  startDirty: z.boolean().optional(),
  customInstructions: CustomInstructionsSchema.optional(),
  replyLanguage: ReplyLanguageSchema.optional(),
  agentOptions: AgentOptionsSchema.optional(),
});
export class StartEpicRunDto extends createZodDto(startEpicRunSchema) {}
