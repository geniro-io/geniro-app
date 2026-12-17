import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { TASK_ATTACHMENTS_DIR_NAME } from '../../tasks/utils/task-attachments';
import { ARTIFACTS_DIR_NAME } from '../services/artifact-store.service';
import { ATTACHMENTS_DIR_NAME } from '../services/attachment-store.service';
import { CHAT_UPLOADS_DIR_NAME } from '../services/chat-upload-store.service';
import { isWithinDirectory } from './path-within';

/** The folders under Geniro's data folder that hold what chats and cards show: pictures, pages, card files, phone uploads. */
const SHOWN_DATA_FOLDERS = [
  ATTACHMENTS_DIR_NAME,
  ARTIFACTS_DIR_NAME,
  TASK_ATTACHMENTS_DIR_NAME,
  CHAT_UPLOADS_DIR_NAME,
];

/**
 * Whether a path lies in Geniro's own data folder outside what it keeps for
 * chats and cards: `daemon.json` with the launch token, `settings.json`, the
 * database, the logs. Such a file is never shown, asked or not. The folders a
 * thread works in that live under the data folder (a card's worktree, a
 * stand's folder) stay readable; the data folder itself never counts as one.
 */
export function isGeniroOwnData(
  path: string,
  dataFolder: string,
  workFolders: readonly string[],
): boolean {
  const data = spellingsOf(dataFolder);
  const target = resolve(path);
  if (!data.some((folder) => isWithinDirectory(target, folder))) {
    return false;
  }
  const shown = [
    ...data.flatMap((folder) =>
      SHOWN_DATA_FOLDERS.map((name) => join(folder, name)),
    ),
    ...workFolders
      .flatMap(spellingsOf)
      .filter(
        (folder) =>
          !data.includes(folder) &&
          data.some((root) => isWithinDirectory(folder, root)),
      ),
  ];
  return !shown.some((folder) => isWithinDirectory(target, folder));
}

/** A folder as written and on its real path (`/var` is `/private/var` on macOS). */
function spellingsOf(folder: string): string[] {
  const written = resolve(folder);
  try {
    const real = realpathSync(written);
    return real === written ? [written] : [written, real];
  } catch {
    return [written];
  }
}
