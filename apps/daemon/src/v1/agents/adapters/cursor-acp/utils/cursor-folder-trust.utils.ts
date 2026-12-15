import { homedir } from 'node:os';
import { join } from 'node:path';

import { shellLine } from '../../../../handoff/utils/shell-line';
import type { UntrustedFolder } from '../../adapter.types';
import {
  CURSOR_FOLDER_REFUSAL_PATTERN,
  CURSOR_TRUST_MARKER_FILE,
} from '../cursor-acp.const';
import {
  type CursorDataDirSeed,
  cursorProjectsDir,
  realPath,
} from './cursor-data-dir.utils';
import { cursorProjectKey } from './cursor-delegate-transcript.utils';

/**
 * The CLI's refusal to work in an untrusted folder, in words and with the
 * folder the user may trust, or null for any other message.
 *
 * Measured on 2026.12.14-b001b4d with a throwaway home: one `--trust` run
 * writes the marker, after which the folder and every folder inside it open
 * without the flag, a folder above it or beside it under the same prefix does
 * not, and deleting the marker brings the refusal back.
 */
export function cursorFolderRefusal(
  message: string,
  where: Pick<CursorDataDirSeed, 'homeDir' | 'env'> = {},
): { message: string; untrustedFolder: UntrustedFolder } | null {
  const folder = CURSOR_FOLDER_REFUSAL_PATTERN.exec(message)?.[1];
  if (folder === undefined) {
    return null;
  }
  const path = realPath(folder);
  const marker = join(
    cursorProjectsDir(where),
    cursorProjectKey(path),
    CURSOR_TRUST_MARKER_FILE,
  );
  const home = `${where.homeDir ?? homedir()}/`;
  return {
    message: `Cursor does not trust the folder ${folder} yet, so it did not start there. To allow it, press Trust this folder, or run ${shellLine('cd', [folder])} && cursor-agent in Terminal, choose to trust the folder, then try again here.`,
    untrustedFolder: {
      path,
      consequence: `Cursor will remember this folder, and the folders inside it, as trusted. To undo that later, delete ${marker.startsWith(home) ? `~/${marker.slice(home.length)}` : marker}.`,
    },
  };
}
