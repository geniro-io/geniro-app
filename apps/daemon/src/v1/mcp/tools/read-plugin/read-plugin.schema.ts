import { toolInputSchema } from '../tool-args';
import { ReadPluginArgsSchema } from './read-plugin.reader';

export function readPluginSchema(): Record<string, unknown> {
  return toolInputSchema(ReadPluginArgsSchema);
}
