import { z } from 'zod';

import { PLUGIN_SLUG_RE } from '../../../plugins/plugins.types';
import type {
  PluginCopy,
  PluginListing,
} from '../../../plugins/services/plugin-proposal.service';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

export const ReadPluginArgsSchema = z
  .object({
    slug: z
      .string()
      .regex(PLUGIN_SLUG_RE, 'must be a plugin slug')
      .optional()
      .describe("The plugin to copy; leave it out to list this chat's plugins"),
  })
  .strict();

export type ReadPluginQuery = z.infer<typeof ReadPluginArgsSchema>;

export function readReadPluginArgs(
  args: Record<string, unknown>,
): ToolArgs<ReadPluginQuery> {
  return readToolArgs(ReadPluginArgsSchema, args);
}

export function pluginListText(plugins: PluginListing[]): string {
  return JSON.stringify({ plugins });
}

export function pluginCopyText(copy: PluginCopy): string {
  return JSON.stringify(copy);
}
