import { z } from 'zod';

import { createRunGroupSchema } from '../../../agents/dto/run-group.dto';
import { toolInputSchema } from '../tool-args';

export const saveGroupArgsSchema = createRunGroupSchema
  .extend({
    id: z
      .string()
      .min(1)
      .optional()
      .describe('The id of the group to change; omitted creates a new one'),
    autoCwd: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe(
        'A project folder whose new chats file here; null clears the rule',
      ),
    autoTeamId: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe('A team slug whose runs file here; null clears the rule'),
  })
  .strict();

export function saveGroupSchema(): Record<string, unknown> {
  return toolInputSchema(saveGroupArgsSchema);
}
