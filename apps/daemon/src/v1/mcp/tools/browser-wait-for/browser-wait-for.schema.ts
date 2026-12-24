import { toolInputSchema } from '../tool-args';
import { BrowserWaitForArgsSchema } from './browser-wait-for.reader';

/** `browser_wait_for`'s arguments — generated from the schema they are parsed with. */
export function browserWaitForSchema(): Record<string, unknown> {
  return toolInputSchema(BrowserWaitForArgsSchema);
}
