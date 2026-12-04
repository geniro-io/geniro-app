import { realpathSync } from 'node:fs';
import { basename } from 'node:path';

import { executableOnPath } from '../../../utils/executable-on-path';

/**
 * Whether this `cursor-agent` — a path, or a bare name looked up on `PATH` as
 * a spawn would — is Grok Build's binary: Cursor's switch
 * (`cursor-agent update --channel grok`, also run on its own in an interactive
 * terminal) relinks it to `$GROK_HOME/bin/agent-host`, which has no `acp` and
 * opens its terminal UI instead. False when it cannot be found.
 */
export function isSwitchedToGrok(
  command: string,
  path: string | undefined = process.env.PATH,
): boolean {
  const found = executableOnPath(command, path);
  if (found === null) {
    return false;
  }
  try {
    return basename(realpathSync(found)).startsWith('agent-host');
  } catch {
    return false;
  }
}
