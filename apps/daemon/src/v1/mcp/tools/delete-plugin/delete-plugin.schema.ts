import { z } from 'zod';

import { PLUGIN_SLUG_RE } from '../../../plugins/plugins.types';
import { toolInputSchema } from '../tool-args';

export const deletePluginArgsSchema = z
  .object({
    slug: z
      .string()
      .regex(PLUGIN_SLUG_RE, 'must be a plugin slug')
      .describe('The slug of the plugin to delete'),
  })
  .strict();

export function deletePluginSchema(): Record<string, unknown> {
  return toolInputSchema(deletePluginArgsSchema);
}
