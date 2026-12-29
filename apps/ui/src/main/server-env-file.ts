import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

/** Names a server's file of tokens to the daemon, and to the git readers here. */
export const SERVER_ENV_FILE_ENV = 'GENIRO_SERVER_ENV_FILE';

/** What `geniro login` keeps an access key in on Linux. */
const CLI_LOGIN = join('geniro', 'credentials.json');

/**
 * Whether a path opens a file with keys of Geniro on this machine, whose text
 * no answer of ours may carry: the one a server keeps its agents' tokens in,
 * and the login of the `geniro` command, wherever the user's shell keeps such
 * files. A home folder can be a repository too.
 * TWIN: `isGeniroCredentialFile` in `apps/daemon/src/v1/agents/utils/geniro-own-data.ts`.
 */
export function isGeniroKeyFile(path: string): boolean {
  if ([resolve(path), whereItStood(path)].some(isCliLogin)) {
    return true;
  }
  const own = [
    process.env[SERVER_ENV_FILE_ENV],
    ...[process.env.XDG_CONFIG_HOME, join(homedir(), '.config')].map(
      (folder) => folder && join(folder, CLI_LOGIN),
    ),
  ].filter((file): file is string => Boolean(file));
  const place = placeOf(path);
  return own.some(
    (file) => resolve(path) === resolve(file) || place === placeOf(file),
  );
}

function isCliLogin(path: string): boolean {
  return path.endsWith(`/${CLI_LOGIN}`);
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
