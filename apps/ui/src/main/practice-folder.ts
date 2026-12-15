import { mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type {
  PracticeFolderMade,
  PracticeFolderRemoval,
} from '../shared/contracts';
import { pathIsInside } from '../shared/path-inside';

/**
 * TWIN: the same two names in
 * `apps/daemon/src/v1/agents/utils/own-work-folders.ts`, by which the daemon
 * knows this folder as one geniro made. Change one and change the other.
 */
export const PRACTICE_DIR_NAME = 'practice';
export const PRACTICE_SAMPLE_FOLDER_NAME = 'shop-website';

const README =
  'A sample folder Geniro made for the practice. Nothing of yours is here.\n';

const FILE_IN_THE_WAY = new Set(['EEXIST', 'ENOTDIR']);

export function practiceFolderPath(userData: string): string {
  return join(userData, PRACTICE_DIR_NAME, PRACTICE_SAMPLE_FOLDER_NAME);
}

/** The sample folder as spelled under userData and as resolved on disk, which differ when userData sits under a symlink. */
export async function practiceFolderNames(userData: string): Promise<string[]> {
  const dir = practiceFolderPath(userData);
  const resolved = await realpath(dir).catch(() => dir);
  return [...new Set([dir, resolved])];
}

function errorCode(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException | null)?.code;
}

/** Creates the sample folder (kept when it is already there) and answers its path, or why it could not. */
export async function createPracticeFolder(
  userData: string,
): Promise<PracticeFolderMade> {
  const dir = practiceFolderPath(userData);
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(join(dir, 'README.md'), README, { flag: 'wx' }).catch(
      (err: unknown) => {
        if (errorCode(err) !== 'EEXIST') {
          throw err;
        }
      },
    );
    return { ok: true, path: await realpath(dir) };
  } catch (err) {
    return {
      ok: false,
      error: FILE_IN_THE_WAY.has(errorCode(err) ?? '')
        ? 'The sample folder could not be made because a file is in its place.'
        : 'The sample folder could not be made.',
    };
  }
}

/**
 * Removes the sample folder only when no thread works in it and no project is
 * set on it now, asked of the daemon right before the delete; an answer it
 * cannot get keeps the folder.
 */
export async function removePracticeFolder(
  userData: string,
  readFoldersInUse: () => Promise<readonly string[] | null>,
): Promise<PracticeFolderRemoval> {
  const names = await practiceFolderNames(userData);
  const folders = await readFoldersInUse();
  if (folders === null) {
    return 'unchecked';
  }
  if (
    folders.some((folder) => names.some((name) => pathIsInside(folder, name)))
  ) {
    return 'in-use';
  }
  await rm(practiceFolderPath(userData), { recursive: true, force: true });
  return 'removed';
}
