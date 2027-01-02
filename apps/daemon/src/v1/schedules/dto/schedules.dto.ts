import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { REPEATED_CREATE_SHAPE } from '../../../utils/repeated-create';
import { startTaskRunSchema } from '../../tasks/dto/task-run.dto';
import {
  DueScheduleFireSchema,
  SCHEDULE_NAME_MAX_CHARS,
  SCHEDULE_PROMPT_MAX_CHARS,
  ScheduleFireWireSchema,
  ScheduleNotifiedKindSchema,
  ScheduleRepeatSchema,
  ScheduleTargetSchema,
  ScheduleWireSchema,
} from '../schedules.types';

export const createScheduleSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().trim().min(1).max(SCHEDULE_NAME_MAX_CHARS),
  prompt: z.string().trim().min(1).max(SCHEDULE_PROMPT_MAX_CHARS),
  target: ScheduleTargetSchema.partial()
    .optional()
    .describe(
      'Who runs it; anything left out falls back to the project. Approval defaults to auto',
    ),
  repeat: ScheduleRepeatSchema,
  enabled: z.boolean().optional(),
});
export type CreateScheduleInput = z.infer<typeof createScheduleSchema>;
export class CreateScheduleDto extends createZodDto(
  createScheduleSchema.extend(REPEATED_CREATE_SHAPE),
) {}

export const updateScheduleSchema = createScheduleSchema.partial();
export type UpdateScheduleInput = z.infer<typeof updateScheduleSchema>;
export class UpdateScheduleDto extends createZodDto(updateScheduleSchema) {}

export class ListSchedulesQueryDto extends createZodDto(
  z.object({ projectId: z.string().min(1).optional() }),
) {}

export class ScheduleDto extends createZodDto(ScheduleWireSchema) {}

export class SchedulesDto extends createZodDto(
  z.object({ schedules: z.array(ScheduleWireSchema) }),
) {}

export class ScheduleFireDto extends createZodDto(ScheduleFireWireSchema) {}

export class ScheduleFiresQueryDto extends createZodDto(
  z.object({
    before: z.iso.datetime().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class ScheduleFiresDto extends createZodDto(
  z.object({ fires: z.array(ScheduleFireWireSchema), more: z.boolean() }),
) {}

export class ScheduleNotifiedDto extends createZodDto(
  z.object({ kind: ScheduleNotifiedKindSchema }),
) {}

export class DueScheduleFiresDto extends createZodDto(
  z.object({
    fires: z.array(DueScheduleFireSchema),
    anyEnabled: z
      .boolean()
      .describe(
        'Whether anything can still fire — Electron main holds the daemon open while it can',
      ),
  }),
) {}

/**
 * The start of a claimed fire, by Electron main: the branch it cut (null when
 * the project folder is in no repository) and the user's run settings with
 * the worktree's git stamp. The run's own folder the daemon derives.
 */
export const startScheduleFireSchema = startTaskRunSchema
  .pick({
    startSha: true,
    startDirty: true,
    customInstructions: true,
    replyLanguage: true,
    agentOptions: true,
  })
  .extend({
    branch: z.string().min(1).nullable(),
    folder: z
      .string()
      .min(1)
      .describe(
        "The project folder the worktree was cut from: refused once the schedule's project has another",
      ),
    elsewhere: z
      .boolean()
      .describe(
        'Whether it was made ready for another machine, with no worktree cut: handed out again once its agent works in another place',
      ),
    twelveHourClock: z
      .boolean()
      .optional()
      .describe(
        "Whether the Mac shows a 12-hour clock, which the chat's title and first row name the run's time in",
      ),
  });
export type StartScheduleFireInput = z.infer<typeof startScheduleFireSchema>;
export class StartScheduleFireDto extends createZodDto(
  startScheduleFireSchema,
) {}

/** TWIN PARSER: `MAX_PREPARE_FAILURE_CHARS` in `apps/ui/src/main/task-run-start.ts`. */
export class ScheduleFireFailedDto extends createZodDto(
  z.object({ reason: z.string().min(1).max(1000) }),
) {}

export class FinishedScheduleWorktreesQueryDto extends createZodDto(
  z.object({ fireIds: z.array(z.string().min(1)).max(500) }),
) {}

export class FinishedScheduleWorktreesDto extends createZodDto(
  z.object({ finished: z.array(z.string()) }),
) {}
