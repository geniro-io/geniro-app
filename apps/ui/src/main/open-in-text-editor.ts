import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';

import type { TextEditorOutcome } from '../shared/contracts';

/** macOS's own opener: `-t` hands a file to the default TEXT editor only. */
const OPEN_BINARY = '/usr/bin/open';

/**
 * Opens a text file an agent named in the user's default text editor, through
 * `open -t`: the file is handed to the app macOS keeps for plain text, never to
 * the app its type names, so a script, a `.command` or an app bundle is shown
 * as text and nothing is started. A folder (an app bundle is one) is refused.
 * The argument list goes to `execFile`, never a shell. Every failure is an
 * outcome with its reason, never a rejection.
 */
export async function openInTextEditor(
  target: string,
): Promise<TextEditorOutcome> {
  let real: string;
  try {
    real = await realpath(target);
  } catch {
    return { opened: false, reason: 'nothing is at that path' };
  }
  try {
    if (!(await stat(real)).isFile()) {
      return { opened: false, reason: 'that is not a file' };
    }
  } catch (error) {
    return {
      opened: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  return new Promise((resolve) => {
    execFile(OPEN_BINARY, ['-t', real], (error) => {
      resolve(
        error === null
          ? { opened: true }
          : { opened: false, reason: error.message },
      );
    });
  });
}
