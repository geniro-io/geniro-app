import { toolInputSchema } from '../tool-args';
import { BrowserSetWidthArgsSchema } from './browser-set-width.reader';

/** `browser_set_width`'s arguments — generated from the schema they are parsed with. */
export function browserSetWidthSchema(): Record<string, unknown> {
  return toolInputSchema(BrowserSetWidthArgsSchema);
}
