import type { McpToolIndexHint } from '../../mcp.types';
import { toolInputSchema } from '../tool-args';
import { SavePluginArgsSchema } from './save-plugin.reader';

/** `save_plugin`'s arguments — generated from the schema they are parsed with. */
export function savePluginSchema(): Record<string, unknown> {
  return toolInputSchema(SavePluginArgsSchema);
}

/** How `execute`'s index names it: from its schema it would show `buttons` alone. */
export function savePluginIndexHint(): McpToolIndexHint {
  return {
    input: '{dir, sample}',
    note: 'not a CLI plugin',
  };
}
