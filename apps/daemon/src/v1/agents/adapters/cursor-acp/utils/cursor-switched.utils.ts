import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

import { executableOnPath } from '../../../utils/executable-on-path';
import { asRecord } from '../../../utils/json-util';
import {
  CURSOR_CONFIG_DIR_ENV,
  CURSOR_GROK_HOST_PREFIX,
  CURSOR_SWITCH_RECORD_NAME,
  CURSOR_SWITCH_STATES,
} from '../cursor-acp.const';

/**
 * Whether the file is Grok Build's binary, which has no `acp`. Both Grok
 * Build's installer (when the name is free) and Cursor's own switch
 * (`cursor-agent update --channel grok`) link `cursor-agent` to it.
 *
 * TWIN: `isGrokHost` in `apps/ui/src/main/agents/cursor-agent.ts`.
 */
export function isGrokHost(path: string): boolean {
  try {
    return basename(realpathSync(path)).startsWith(CURSOR_GROK_HOST_PREFIX);
  } catch {
    return false;
  }
}

/** {@link isGrokHost} for a path, or a bare name looked up on `PATH` as a spawn would. */
export function runsGrokHost(
  command: string,
  path: string | undefined = process.env.PATH,
): boolean {
  const found = executableOnPath(command, path);
  return found !== null && isGrokHost(found);
}

/**
 * Whether Cursor itself switched to Grok Build, from the record its CLI keeps.
 *
 * TWIN: `isSwitchRecorded` in `apps/ui/src/main/agents/cursor-agent.ts`.
 */
export function isSwitchRecorded(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const xdg = env.XDG_CONFIG_HOME?.trim();
  const configDir =
    env[CURSOR_CONFIG_DIR_ENV]?.trim() ||
    (xdg ? join(xdg, 'cursor') : join(env.HOME ?? homedir(), '.cursor'));
  try {
    const record = asRecord(
      JSON.parse(
        readFileSync(join(configDir, CURSOR_SWITCH_RECORD_NAME), 'utf8'),
      ),
    );
    const { schema, state } = record ?? {};
    return (
      typeof schema === 'number' &&
      schema >= 1 &&
      CURSOR_SWITCH_STATES.some((switched) => switched === state)
    );
  } catch {
    return false;
  }
}
