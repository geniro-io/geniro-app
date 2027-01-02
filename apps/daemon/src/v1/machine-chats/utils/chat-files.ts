import { readdir, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';

import { environment } from '../../../environments';
import type { CopyFile } from '../machine-chats.types';

/** The folders a chat keeps files of its own in, each holding one folder per chat. */
const FOLDERS = ['attachments', 'artifacts'] as const;

/** Every file of the chat, named from the data folder. A link is left out: it could lead anywhere. */
export async function filesOf(runId: string): Promise<CopyFile[]> {
  const files: CopyFile[] = [];
  const walk = async (relative: string): Promise<void> => {
    const entries = await readdir(join(environment.userDataDir, relative), {
      withFileTypes: true,
    }).catch(() => []);
    for (const entry of entries) {
      const path = join(relative, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
      } else if (entry.isFile()) {
        const { size, mtimeMs } = await stat(
          join(environment.userDataDir, path),
        );
        files.push({
          path: path.split(sep).join('/'),
          size,
          stamp: `${size}-${Math.round(mtimeMs)}`,
        });
      }
    }
  };
  for (const folder of FOLDERS) {
    await walk(join(folder, runId));
  }
  return files.toSorted((a, b) => (a.path < b.path ? -1 : 1));
}

/** Where a file another machine names goes here; null for a name that is not one of this chat's. */
export function copiedPath(runId: string, path: string): string | null {
  const [folder, chat, ...rest] = path.split('/');
  return FOLDERS.some((known) => known === folder) &&
    chat === runId &&
    rest.length > 0 &&
    rest.every((part) => /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(part))
    ? join(environment.userDataDir, folder!, chat, ...rest)
    : null;
}
