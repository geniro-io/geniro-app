import { execFile } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';

import type { TextEditorOutcome } from '../shared/contracts';

/** macOS's own opener: `-t` hands a file to the default TEXT editor only. */
const OPEN_BINARY = '/usr/bin/open';

/**
 * Opens a text file an agent named in the user's default text editor, through
 * `open -t`: the file is handed to the app macOS keeps for plain text, never to
 * the app its type names, so a script, a `.command` or an app bundle is shown
 * as text and nothing is started. A folder (an app bundle is one) is refused.
 * The argument list goes to `execFile`, never a shell.
 */
export function openInTextEditor(target: string): Promise<TextEditorOutcome> {
  let real: string;
  try {
    real = realpathSync(target);
  } catch {
    return Promise.resolve({
      opened: false,
      reason: 'nothing is at that path',
    });
  }
  if (!statSync(real).isFile()) {
    return Promise.resolve({ opened: false, reason: 'that is not a file' });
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
