import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { ScheduleTargetSchema } from '../../schedules/schedules.types';
import { startTaskRunSchema } from '../../tasks/dto/task-run.dto';
import {
  DueTriggerStartSchema,
  TriggerSourceSchema,
  TriggerWireSchema,
} from '../triggers.types';

const createTriggerSchema = z.object({
  source: TriggerSourceSchema,
  projectId: z.string().min(1),
  place: z.string().min(1).max(64),
  placeName: z.string().trim().min(1).max(120),
  target: ScheduleTargetSchema.partial()
    .optional()
    .describe(
      'Who runs it; anything left out falls back to the project. Approval defaults to ask',
    ),
  enabled: z.boolean().optional(),
});
export type CreateTriggerInput = z.infer<typeof createTriggerSchema>;
export class CreateTriggerDto extends createZodDto(createTriggerSchema) {}

const updateTriggerSchema = createTriggerSchema
  .omit({ source: true })
  .partial();
export type UpdateTriggerInput = z.infer<typeof updateTriggerSchema>;
export class UpdateTriggerDto extends createZodDto(updateTriggerSchema) {}

export class TriggerDto extends createZodDto(TriggerWireSchema) {}

export class TriggersDto extends createZodDto(
  z.object({ triggers: z.array(TriggerWireSchema) }),
) {}

export class DueTriggerStartsDto extends createZodDto(
  z.object({
    starts: z.array(DueTriggerStartSchema),
    listening: z
      .boolean()
      .describe(
        'Whether a message can still come in: Electron main holds the daemon open while it can',
      ),
  }),
) {}

const startTriggerRunSchema = startTaskRunSchema
  .pick({
    startSha: true,
    startDirty: true,
    customInstructions: true,
    replyLanguage: true,
    agentOptions: true,
  })
  .extend({ branch: z.string().min(1).nullable() });
export type StartTriggerRunInput = z.infer<typeof startTriggerRunSchema>;
export class StartTriggerRunDto extends createZodDto(startTriggerRunSchema) {}

export class TriggerRunStartedDto extends createZodDto(
  z.object({ runId: z.string() }),
) {}

/** TWIN PARSER: `MAX_PREPARE_FAILURE_CHARS` in `apps/ui/src/main/task-run-start.ts`. */
export class TriggerStartFailedDto extends createZodDto(
  z.object({ reason: z.string().min(1).max(1000) }),
) {}

export class FinishedTriggerWorktreesQueryDto extends createZodDto(
  z.object({ startIds: z.array(z.string().min(1)).max(500) }),
) {}

export class FinishedTriggerWorktreesDto extends createZodDto(
  z.object({ finished: z.array(z.string()) }),
) {}
