import { shellLine } from '../../../../handoff/utils/shell-line';
import { CURSOR_FOLDER_REFUSAL_PATTERN } from '../cursor-acp.const';

/** The CLI's refusal to work in an untrusted folder, in words, or null for any other message. */
export function cursorFolderRefusal(message: string): string | null {
  const folder = CURSOR_FOLDER_REFUSAL_PATTERN.exec(message)?.[1];
  return folder === undefined
    ? null
    : `Cursor does not trust the folder ${folder} yet, so it did not start there. To allow it, run ${shellLine('cd', [folder])} && cursor-agent in Terminal, choose to trust the folder, then try again here.`;
}
