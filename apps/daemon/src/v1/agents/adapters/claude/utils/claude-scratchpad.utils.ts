import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

import { asString } from '../../../utils/json-util';

/** Moves Claude Code's temporary files off the system's own folder. */
export const CLAUDE_TMPDIR_ENV = 'CLAUDE_CODE_TMPDIR';

/**
 * The scratchpad `init` names for its session (`scratchpad_path`, seen on
 * 2.1.354), or null when it names none — a build without the field, the
 * scratchpad switched off — or a folder that is not this session's.
 */
export function readScratchpadPath(
  root: Record<string, unknown>,
  sessionId: string,
): string | null {
  const path = asString(root.scratchpad_path);
  return path !== null &&
    isAbsolute(path) &&
    resolve(path) === path &&
    basename(path) === 'scratchpad' &&
    basename(dirname(path)) === sessionId
    ? path
    : null;
}

/**
 * The folder Claude Code keeps this user's temporary files in, one folder per
 * project below it: `claude-<uid>` in `CLAUDE_CODE_TMPDIR`, else in `/tmp` on a
 * Mac and the system's temporary folder elsewhere (its documented default).
 */
function claudeTempRoot(env: NodeJS.ProcessEnv): string | null {
  const uid = process.getuid?.();
  const base =
    env[CLAUDE_TMPDIR_ENV] ||
    (process.platform === 'darwin' ? '/tmp' : tmpdir());
  try {
    return uid === undefined ? null : join(realpathSync(base), `claude-${uid}`);
  } catch {
    return null;
  }
}

/** Whether `path` is `<temporary folder>/<project>/<session>/scratchpad` of a CLI started with `env`. */
export function inClaudeTempRoot(
  path: string,
  env: NodeJS.ProcessEnv,
): boolean {
  return dirname(dirname(dirname(path))) === claudeTempRoot(env);
}
