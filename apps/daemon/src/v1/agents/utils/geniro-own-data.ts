import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { TASK_ATTACHMENTS_DIR_NAME } from '../../tasks/utils/task-attachments';
import { TASK_WORKTREES_DIR_NAME } from '../../tasks/utils/task-worktree';
import { ARTIFACTS_DIR_NAME } from '../services/artifact-store.service';
import { ATTACHMENTS_DIR_NAME } from '../services/attachment-store.service';
import { CHAT_UPLOADS_DIR_NAME } from '../services/chat-upload-store.service';
import { PRACTICE_DIR_NAME } from './own-work-folders';
import { isWithinDirectory } from './path-within';

/**
 * The folders under Geniro's data folder that are not Geniro's own data: what
 * chats and cards show (pictures, pages, card files, phone uploads) and the
 * user's own work (cards' worktrees, the practice's sample project). A file
 * there is read like any other, asked about first when it lies outside the
 * thread's folders.
 */
const NOT_OWN_DATA_FOLDERS = [
  ATTACHMENTS_DIR_NAME,
  ARTIFACTS_DIR_NAME,
  TASK_ATTACHMENTS_DIR_NAME,
  CHAT_UPLOADS_DIR_NAME,
  TASK_WORKTREES_DIR_NAME,
  PRACTICE_DIR_NAME,
];

/**
 * Whether a path lies in Geniro's own data folder outside the folders that
 * hold chats', cards' and the user's own files: `daemon.json` with the launch
 * token, `settings.json`, the database, the logs, the plugins. Such a file is
 * never shown, asked or not. The folders a thread works in that live under the
 * data folder stay readable too; the data folder itself never counts as one.
 * Every path is judged as written, on its real path (`/var` is `/private/var`
 * on macOS) and by the folders it opens through, so a different spelling of the
 * same folder agrees.
 */
export function isGeniroOwnData(
  path: string,
  dataFolder: string,
  workFolders: readonly string[],
): boolean {
  const data = spellingsOf(dataFolder);
  const target = spellingsOf(path);
  if (!target.some((spelling) => within(spelling, data))) {
    return false;
  }
  const notOwn = [
    ...data.flatMap((folder) =>
      NOT_OWN_DATA_FOLDERS.map((name) => join(folder, name)),
    ),
    ...workFolders
      .flatMap(spellingsOf)
      .filter(
        (folder) =>
          !data.includes(folder) &&
          placeOf(folder) !== placeOf(dataFolder) &&
          within(folder, data),
      ),
  ];
  return !target.some((spelling) => within(spelling, notOwn));
}

/**
 * Whether a path opens a file with keys of this machine that Geniro made or
 * wrote, under whatever name: a link to it, a hard link, its real path.
 * TWIN: `keyFilesOf` in `apps/ui/src/main/key-files.ts`.
 */
export function isGeniroCredentialFile(
  path: string,
  files: readonly string[],
): boolean {
  const target = spellingsOf(path);
  if (target.some(isKeptInConfig)) {
    return true;
  }
  const place = placeOf(path);
  return [...files, ...keptInConfig()].some(
    (file) =>
      spellingsOf(file).some((spelling) => target.includes(spelling)) ||
      (place !== null && place === placeOf(file)),
  );
}

/**
 * What `geniro login` keeps an access key in on Linux, and `gh` and `glab`
 * their sign-ins, under the user's own `XDG_CONFIG_HOME` when their shell sets one, which this
 * process may not see.
 * TWIN: `loginFile` in `packages/client/src/cli/login-store.ts` writes the first.
 */
const KEPT_IN_CONFIG = [
  join('geniro', 'credentials.json'),
  join('gh', 'hosts.yml'),
  join('glab-cli', 'config.yml'),
];

function isKeptInConfig(path: string): boolean {
  return KEPT_IN_CONFIG.some((name) => path.endsWith(`/${name}`));
}

function keptInConfig(): string[] {
  const { XDG_CONFIG_HOME, GH_CONFIG_DIR, GLAB_CONFIG_DIR } = process.env;
  return [
    ...[XDG_CONFIG_HOME, join(homedir(), '.config')].flatMap((folder) =>
      folder ? KEPT_IN_CONFIG.map((name) => join(folder, name)) : [],
    ),
    ...(GH_CONFIG_DIR ? [join(GH_CONFIG_DIR, 'hosts.yml')] : []),
    ...(GLAB_CONFIG_DIR ? [join(GLAB_CONFIG_DIR, 'config.yml')] : []),
  ];
}

function within(path: string, folders: readonly string[]): boolean {
  if (folders.some((folder) => isWithinDirectory(path, folder))) {
    return true;
  }
  const places = new Set(folders.map(placeOf));
  places.delete(null);
  for (let at = path; ; at = dirname(at)) {
    if (places.has(placeOf(at))) {
      return true;
    }
    if (dirname(at) === at) {
      return false;
    }
  }
}

/**
 * Which folder or file a path opens, whatever it is called. macOS opens one
 * folder under several names that `realpath` keeps apart: another letter case,
 * `/System/Volumes/Data` in front, `/.nofollow` in front.
 */
function placeOf(path: string): string | null {
  try {
    const { dev, ino } = statSync(path, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return null;
  }
}

/** A path as written and on its real path (its folder's, when it does not exist yet). */
function spellingsOf(path: string): string[] {
  const written = resolve(path);
  const real = realOf(written) ?? realInside(written);
  return real === null || real === written ? [written] : [written, real];
}

function realOf(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

function realInside(path: string): string | null {
  const folder = realOf(dirname(path));
  return folder === null ? null : join(folder, basename(path));
}
