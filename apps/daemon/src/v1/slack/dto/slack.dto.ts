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

export class SlackChannelsDto extends createZodDto(
  z.object({ channels: z.array(SlackChannelSchema) }),
) {}
