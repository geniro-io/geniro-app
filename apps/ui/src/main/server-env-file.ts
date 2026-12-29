import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

/** Names a server's file of tokens to the daemon, and to the git readers here. */
export const SERVER_ENV_FILE_ENV = 'GENIRO_SERVER_ENV_FILE';

/**
 * Whether a path opens the file this server keeps its agents' tokens in, whose
 * text no answer of ours may carry: a home folder can be a repository too.
 * TWIN: `isGeniroCredentialFile` in `apps/daemon/src/v1/agents/utils/geniro-own-data.ts`.
 */
export function isServerEnvFile(path: string): boolean {
  const own = process.env[SERVER_ENV_FILE_ENV];
  if (own === undefined) {
    return false;
  }
  return resolve(path) === resolve(own) || placeOf(path) === placeOf(own);
}

function placeOf(path: string): string {
  try {
    const { dev, ino } = statSync(path, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return whereItStood(path);
  }
}

/** A file gone from the disk still stands in the history of a repository, under the real path of its folder. */
function whereItStood(path: string): string {
  try {
    return join(realpathSync(dirname(path)), basename(path));
  } catch {
    return resolve(path);
  }
}
