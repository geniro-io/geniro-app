import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { SlackChannelSchema, SlackStatusSchema } from '../slack.types';

export class SlackStatusDto extends createZodDto(SlackStatusSchema) {}

export class SaveSlackTokensDto extends createZodDto(
  z.object({
    appToken: z.string(),
    botToken: z.string(),
  }),
) {
  /** A refused body is answered and logged without what was in it. */
  static readonly hidesInput = true;
}

export class SlackCodeDto extends createZodDto(z.object({ code: z.string() })) {
  /** A refused body is answered and logged without what was in it. */
  static readonly hidesInput = true;
}

export class SlackCompanyAppDto extends createZodDto(
  z.object({ clientId: z.string() }),
) {
  /** A Client Secret pasted here by mistake is neither answered nor logged. */
  static readonly hidesInput = true;
}

export class JoinSlackCompanyDto extends createZodDto(
  z.object({ clientId: z.string(), name: z.string() }),
) {
  /** A refused body is answered and logged without what was in it. */
  static readonly hidesInput = true;
}

export class CancelSlackCompanyTaskDto extends createZodDto(
  z.object({
    botId: z
      .string()
      .nullable()
      .describe('The bot of the task; null while none is made'),
  }),
) {}

export class SlackSignInReturnQueryDto extends createZodDto(
  z.object({
    state: z.string().optional(),
    code: z.string().optional(),
    error: z.string().optional(),
  }),
) {
  /** A refused return is answered and logged without its code. */
  static readonly hidesInput = true;
}

export class SlackChannelsDto extends createZodDto(
  z.object({ channels: z.array(SlackChannelSchema) }),
) {}
