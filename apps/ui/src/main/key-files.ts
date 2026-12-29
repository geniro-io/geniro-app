import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

/** Names a server's file of tokens to the daemon, and to the git readers here. */
export const SERVER_ENV_FILE_ENV = 'GENIRO_SERVER_ENV_FILE';

/** What `geniro login` keeps an access key in on Linux, and `gh` its sign-ins. */
const KEPT_IN_CONFIG = [
  join('geniro', 'credentials.json'),
  join('gh', 'hosts.yml'),
];
/** In Geniro's data folder: the sign-ins a server was given, and the rights over the daemon. */
const KEPT_IN_DATA = ['secrets.json', 'daemon.json'];

let dataFolder: string | null = null;

/** Told once, as the app starts: nothing of this folder is shown as a change of a repository. */
export function hideDataFolder(folder: string): void {
  dataFolder = folder;
}

/**
 * Tells the files of a repository whose text no answer of ours may carry, now
 * or as they once stood: a home folder can be a repository too. They are the
 * file a server keeps its agents' tokens in, the logins of the `geniro` and
 * `gh` commands wherever the user's shell keeps such files, all of Geniro's data
 * folder but a repository that lies inside it, and whatever opens one of them
 * under another name.
 * TWIN: `isGeniroCredentialFile` in `apps/daemon/src/v1/agents/utils/geniro-own-data.ts`.
 */
export function keyFilesOf(root: string): (path: string) => boolean {
  const files = [
    process.env[SERVER_ENV_FILE_ENV],
    ...[process.env.XDG_CONFIG_HOME, join(homedir(), '.config')].flatMap(
      (folder) => KEPT_IN_CONFIG.map((name) => folder && join(folder, name)),
    ),
    process.env.GH_CONFIG_DIR && join(process.env.GH_CONFIG_DIR, 'hosts.yml'),
    ...KEPT_IN_DATA.map((name) => dataFolder && join(dataFolder, name)),
  ].filter((file): file is string => Boolean(file));
  const known = new Set(
    files.flatMap((file) => [resolve(file), placeOf(file)]),
  );
  const hidden =
    dataFolder === null || isInside(root, placeOf(dataFolder))
      ? null
      : placeOf(dataFolder);
  return (path) =>
    [resolve(path), whereItStood(path)].some(isKeptInConfig) ||
    known.has(resolve(path)) ||
    known.has(placeOf(path)) ||
    (hidden !== null && isInside(path, hidden));
}

function isKeptInConfig(path: string): boolean {
  return KEPT_IN_CONFIG.some((name) => path.endsWith(`/${name}`));
}

/** Told by the folders it opens through: one folder has several names on macOS. */
function isInside(path: string, folder: string): boolean {
  for (let at = resolve(path); ; at = dirname(at)) {
    if (placeOf(at) === folder) {
      return true;
    }
    if (dirname(at) === at) {
      return false;
    }
  }
}

function placeOf(path: string): string {
  try {
    const { dev, ino } = statSync(path, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return whereItStood(path);
  }
}

/** A file gone from the disk still stands in the history of a repository, under the real path of the nearest folder left. */
function whereItStood(path: string): string {
  const folder = dirname(path);
  try {
    return join(realpathSync(folder), basename(path));
  } catch {
    return folder === path ? path : join(whereItStood(folder), basename(path));
  }
}
