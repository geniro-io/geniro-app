import { z } from 'zod';

import { APP_SETTINGS_FIELDS } from '../../../app-settings/app-settings.types';
import { toolInputSchema } from '../tool-args';

export const readSettingsArgs = z.strictObject({
  fields: z
    .array(z.enum(APP_SETTINGS_FIELDS))
    .max(APP_SETTINGS_FIELDS.length)
    .optional()
    .describe('The settings to read; every one when absent.'),
});

export function readSettingsSchema(): Record<string, unknown> {
  return toolInputSchema(readSettingsArgs);
}
