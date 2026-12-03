import { realpathSync } from 'node:fs';
import { basename } from 'node:path';

/**
 * Whether this `cursor-agent` is Grok Build's binary: Cursor's switch
 * (`cursor-agent update --channel grok`, also run on its own in an interactive
 * terminal) relinks it to `$GROK_HOME/bin/agent-host`, which has no `acp` and
 * opens its terminal UI instead. False when the path cannot be resolved.
 */
export function isSwitchedToGrok(command: string): boolean {
  try {
    return basename(realpathSync(command)).startsWith('agent-host');
  } catch {
    return false;
  }
}
