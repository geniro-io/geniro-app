import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { SlackChannelSchema, SlackStatusSchema } from '../slack.types';

export class SlackStatusDto extends createZodDto(SlackStatusSchema) {}

export class SaveSlackTokensDto extends createZodDto(
  z.object({
    // Their shape is checked past here: a refused body is logged with its values.
    appToken: z.string(),
    botToken: z.string(),
  }),
) {}

export class SlackChannelsDto extends createZodDto(
  z.object({ channels: z.array(SlackChannelSchema) }),
) {}
