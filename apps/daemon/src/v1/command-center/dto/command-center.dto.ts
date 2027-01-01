import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { startTaskRunSchema } from '../../tasks/dto/task-run.dto';
import {
  CommandCenterBoardSchema,
  CommandCenterChatsDiscardedSchema,
  CommandCenterInstructionsConfigSchema,
  CommandCenterStartsSchema,
  CommandCenterThreadStartStateSchema,
  DismissThreadDoneSchema,
  EndPermissionSchema,
  SettingsNoticeReadingsSchema,
  SettingsNoticeSchema,
  SettingsNoticesSchema,
  StandingPermissionsSchema,
  START_FAILURE_MAX_CHARS,
  StartCommandCenterChatSchema,
  StartGroupSchema,
} from '../command-center.types';

/** The most run ids one subset re-read may name. */
const BOARD_RUN_IDS_MAX = 200;

export const commandCenterBoardQuerySchema = z.object({
  runIds: z
    .string()
    .optional()
    .transform((value) =>
      value === undefined
        ? undefined
        : value
            .split(',')
            .map((id) => id.trim())
            .filter((id) => id !== ''),
    )
    .pipe(z.array(z.string()).max(BOARD_RUN_IDS_MAX).optional())
    .describe(
      'Only these runs, comma-separated — a re-read of the cards that moved',
    ),
});
export class CommandCenterBoardQueryDto extends createZodDto(
  commandCenterBoardQuerySchema,
) {}

export class CommandCenterBoardDto extends createZodDto(
  CommandCenterBoardSchema,
) {}

export class StartCommandCenterChatDto extends createZodDto(
  StartCommandCenterChatSchema,
) {}

export class CommandCenterChatsDiscardedDto extends createZodDto(
  CommandCenterChatsDiscardedSchema,
) {}

export const commandCenterStartsQuerySchema = z.object({
  state: z.literal('approved'),
});
export class CommandCenterStartsQueryDto extends createZodDto(
  commandCenterStartsQuerySchema,
) {}

export class CommandCenterStartsDto extends createZodDto(
  CommandCenterStartsSchema,
) {}

/** TWIN PARSER: `MAX_PREPARE_FAILURE_CHARS` in `apps/ui/src/main/task-run-start.ts` cuts to the same length. */
export const commandCenterStartFailedSchema = z.object({
  reason: z.string().min(1).max(START_FAILURE_MAX_CHARS),
});
export class CommandCenterStartFailedDto extends createZodDto(
  commandCenterStartFailedSchema,
) {}

export class CommandCenterInstructionsConfigDto extends createZodDto(
  CommandCenterInstructionsConfigSchema,
) {}

/**
 * Start a cardless thread the drain took: the user's run settings and the
 * folder's git stamp, which live in Electron main. No folder — it runs in its
 * project's own folder, read by the daemon.
 */
export const startThreadRunSchema = startTaskRunSchema.pick({
  startSha: true,
  startDirty: true,
  customInstructions: true,
  replyLanguage: true,
  agentOptions: true,
});
export class StartThreadRunDto extends createZodDto(startThreadRunSchema) {}

export class CommandCenterThreadStartStateDto extends createZodDto(
  CommandCenterThreadStartStateSchema,
) {}

export class StartGroupDto extends createZodDto(StartGroupSchema) {}

export class SettingsNoticesDto extends createZodDto(SettingsNoticesSchema) {}

export class SettingsNoticeDto extends createZodDto(SettingsNoticeSchema) {}

export class SettingsNoticeReadingsDto extends createZodDto(
  SettingsNoticeReadingsSchema,
) {}

export class DismissThreadDoneDto extends createZodDto(
  DismissThreadDoneSchema,
) {}

export class StandingPermissionsDto extends createZodDto(
  StandingPermissionsSchema,
) {}

export class EndPermissionDto extends createZodDto(EndPermissionSchema) {}
