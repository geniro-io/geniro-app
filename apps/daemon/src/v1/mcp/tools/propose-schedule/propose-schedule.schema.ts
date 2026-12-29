import { z } from 'zod';

import {
  ChatApprovalModeSchema,
  HOST_LIST_SCHEDULES_TOOL,
} from '../../../agents/chat.types';
import { AgentKindSchema } from '../../../runs/runs.types';
import {
  SCHEDULE_NAME_MAX_CHARS,
  SCHEDULE_PROMPT_MAX_CHARS,
  ScheduleRepeatSchema,
} from '../../../schedules/schedules.types';
import { toolInputSchema } from '../tool-args';

const { kind, time, date, weekday, everyHours } = ScheduleRepeatSchema.shape;

/** What the form offers; a field a kind does not use may be left out. */
const RepeatArgSchema = z
  .strictObject({
    kind,
    time: time.optional(),
    date: date.optional(),
    weekday: weekday.optional(),
    everyHours: everyHours.optional(),
  })
  .transform((repeat) => ({
    kind: repeat.kind,
    time: repeat.time ?? null,
    date: repeat.date ?? null,
    weekday: repeat.weekday ?? null,
    everyHours: repeat.everyHours ?? null,
  }))
  .describe(
    "When it runs, in the Mac's local time. once: date + time. daily / weekdays: time. weekly: weekday (0 = Sunday) + time. hourly: everyHours (1 to 23) + time, the first run; the step continues straight through midnight (every 5 from 08:00: 08, 13, 18, 23, 04, 09…), starting today, or on date when given. manual: nothing, the user starts it.",
  );

export const ProposeScheduleArgsSchema = z.strictObject({
  action: z
    .enum(['create', 'update', 'pause', 'resume', 'delete', 'run_now'])
    .describe(
      'What the card asks the user to approve. delete removes the schedule for good; run_now starts one run at once and leaves the repeat alone.',
    ),
  scheduleId: z
    .string()
    .min(1)
    .optional()
    .describe(
      `Required for every action but create: the id ${HOST_LIST_SCHEDULES_TOOL} answers. Never with create.`,
    ),
  project: z
    .string()
    .min(1)
    .optional()
    .describe(
      "create only: the project's id or name. Leave it out for this chat's project.",
    ),
  name: z
    .string()
    .min(1)
    .max(SCHEDULE_NAME_MAX_CHARS)
    .optional()
    .describe('create (required) or update: what the user calls it.'),
  prompt: z
    .string()
    .min(1)
    .max(SCHEDULE_PROMPT_MAX_CHARS)
    .optional()
    .describe(
      'create (required) or update: the message the run starts with, whole, written so a fresh chat with no other context can carry it out.',
    ),
  repeat: RepeatArgSchema.optional(),
  agent: AgentKindSchema.optional().describe(
    "create or update: the CLI that runs it. Leave out agent and team for the project's default.",
  ),
  team: z
    .string()
    .min(1)
    .optional()
    .describe(
      'create or update: the slug of a library team that runs it, instead of a single agent.',
    ),
  saved_agent: z
    .string()
    .min(1)
    .optional()
    .describe(
      'create or update: the handle of a saved agent that runs it (list_agents), with its own model, account and approval mode.',
    ),
  approval: ChatApprovalModeSchema.optional().describe(
    "create or update: the run's approval mode, ignored for a team. A new schedule defaults to auto, which lets the agent run its tools without asking: choose another only when the user asks.",
  ),
});

export function proposeScheduleSchema(): Record<string, unknown> {
  return toolInputSchema(ProposeScheduleArgsSchema);
}
