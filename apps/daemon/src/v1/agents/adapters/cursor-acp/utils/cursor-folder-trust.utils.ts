import { realpathSync } from 'node:fs';

import { shellLine } from '../../../../handoff/utils/shell-line';
import { isWithinDirectory } from '../../../utils/path-within';
import { CURSOR_FOLDER_REFUSAL_PATTERN } from '../cursor-acp.const';

/**
 * Whether `cwd` is a folder Geniro made: one strictly inside its data folder,
 * where task worktrees and its own chats' folders live. Read through links, as
 * the CLI reads it, so a link leading out of the data folder is not one.
 */
export function isGeniroFolder(cwd: string, userDataDir: string): boolean {
  try {
    const folder = realpathSync.native(cwd);
    const data = realpathSync.native(userDataDir);
    return folder !== data && isWithinDirectory(folder, data);
  } catch {
    return false;
  }
}

/** The CLI's refusal to work in an untrusted folder, in words, or null for any other message. */
export function cursorFolderRefusal(message: string): string | null {
  const folder = CURSOR_FOLDER_REFUSAL_PATTERN.exec(message)?.[1];
  return folder === undefined
    ? null
    : `Cursor does not trust the folder ${folder} yet, so it did not start there. To allow it, run ${shellLine('cd', [folder])} && cursor-agent in Terminal, choose to trust the folder, then try again here.`;
}
