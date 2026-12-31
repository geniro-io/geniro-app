import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const CLONE_TIMEOUT_MS = 120_000;

/** Whether a file of `from` may be cloned into `to`: clones never cross a volume. */
export async function canCloneFiles(
  from: string,
  to: string,
): Promise<boolean> {
  if (process.platform !== 'darwin') {
    return false;
  }
  const [source, target] = await Promise.all([stat(from), stat(to)]);
  return source.dev === target.dev;
}

/**
 * Put a copy of every file into `directory` under its own name and with its own
 * times, sharing its disk blocks until either side changes.
 *
 * Through `/bin/cp -c`: Node's `copyFile` writes a second copy on macOS. On a
 * disk that cannot clone, `cp` writes a full copy.
 */
export async function cloneFilesInto(
  directory: string,
  files: readonly string[],
): Promise<void> {
  await execFileAsync('/bin/cp', ['-c', '--', ...files, `${directory}/`], {
    timeout: CLONE_TIMEOUT_MS,
  });
}
