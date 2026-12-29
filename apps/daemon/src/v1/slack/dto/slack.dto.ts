import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { SlackChannelSchema, SlackStatusSchema } from '../slack.types';

export class SlackStatusDto extends createZodDto(SlackStatusSchema) {}

export class SaveSlackTokensDto extends createZodDto(
  z.object({
    appToken: z
      .string()
      .trim()
      .regex(/^xapp-[A-Za-z0-9-]{10,300}$/, 'the app token starts with xapp-'),
    botToken: z
      .string()
      .trim()
      .regex(/^xoxb-[A-Za-z0-9-]{10,300}$/, 'the bot token starts with xoxb-'),
  }),
) {}

export class SlackChannelsDto extends createZodDto(
  z.object({ channels: z.array(SlackChannelSchema) }),
) {}
