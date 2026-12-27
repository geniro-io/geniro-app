import { PluginItemSchema } from '../../../agents/chat.types';
import { toolInputSchema } from '../tool-args';

/** `plugin_item`'s arguments — generated from the schema they are parsed with. */
export function pluginItemSchema(): Record<string, unknown> {
  return toolInputSchema(PluginItemSchema);
}
