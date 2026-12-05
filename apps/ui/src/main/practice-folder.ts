import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const PRACTICE_DIR_NAME = 'practice';
export const PRACTICE_SAMPLE_FOLDER_NAME = 'shop-website';

const README =
  'A sample folder Geniro made for the practice. Nothing of yours is here.\n';

export function practiceFolderPath(userData: string): string {
  return join(userData, PRACTICE_DIR_NAME, PRACTICE_SAMPLE_FOLDER_NAME);
}

/** Creates the sample folder (kept when it is already there) and answers its path. */
export async function createPracticeFolder(userData: string): Promise<string> {
  const dir = practiceFolderPath(userData);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await writeFile(join(dir, 'README.md'), README, { flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw err;
    }
  }
  return dir;
}

export async function removePracticeFolder(userData: string): Promise<void> {
  await rm(practiceFolderPath(userData), { recursive: true, force: true });
}
