import { copyFile, lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isMap, isScalar, parseDocument } from 'yaml';

import { atomicWrite } from '../../../utils/atomic-file';
import { type FileMigration, MIGRATION_BACKUPS_DIR } from '../migrations.types';

/** Frozen with the migration, so a later rename of the store's own names cannot change what this step does. */
const LIBRARY_DIR = 'teams';
const TEAM_SUFFIX = '.team.yaml';
const MODE_KEY = 'mode';
export const TEAM_MODE_KEY_ID = '0006-team-mode-key';

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/**
 * `source` without the line of its top-level `mode` key, every other byte as
 * written; null when the file does not parse, is not a block map or has no
 * `mode` on a line of its own.
 */
export function withoutTopLevelMode(source: string): string | null {
  const doc = parseDocument(source);
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    return null;
  }
  const pair = doc.contents.items.find(
    (item) => isScalar(item.key) && item.key.value === MODE_KEY,
  );
  if (
    pair === undefined ||
    !isScalar(pair.key) ||
    (pair.value !== null && !isScalar(pair.value))
  ) {
    return null;
  }
  const start = pair.key.range?.[0];
  const end = (isScalar(pair.value) ? pair.value : pair.key).range?.[1];
  if (start === undefined || end === undefined) {
    return null;
  }
  const lineStart = source.lastIndexOf('\n', start - 1) + 1;
  const newline = source.indexOf('\n', end);
  const lineEnd = newline === -1 ? source.length : newline + 1;
  const rest = source.slice(end, lineEnd).trim();
  if (
    source.slice(lineStart, start).trim() !== '' ||
    (rest !== '' && !rest.startsWith('#'))
  ) {
    return null;
  }
  return source.slice(0, lineStart) + source.slice(lineEnd);
}

/**
 * Removes the line of the top-level `mode` key (`lead` | `relay`) from every
 * team file directly under the library, after copying the file into the
 * migration's backup folder; every other byte stays as the user wrote it. A
 * file {@link withoutTopLevelMode} answers null for is left alone. `down`
 * copies every backup's files back, the earliest copy of each file last.
 */
export const teamModeKey: FileMigration = {
  id: TEAM_MODE_KEY_ID,
  kind: 'files',
  async up(context) {
    const library = join(context.userDataDir, LIBRARY_DIR);
    if (!(await exists(library))) {
      return;
    }
    for (const name of (await readdir(library)).sort()) {
      if (!name.endsWith(TEAM_SUFFIX)) {
        continue;
      }
      const path = join(library, name);
      const stat = await lstat(path);
      if (!stat.isFile()) {
        continue;
      }
      const stripped = withoutTopLevelMode(await readFile(path, 'utf8'));
      if (stripped === null) {
        continue;
      }
      context.backup(path);
      await atomicWrite(path, stripped);
    }
  },
  async down({ userDataDir }) {
    const backups = join(userDataDir, MIGRATION_BACKUPS_DIR);
    if (!(await exists(backups))) {
      return;
    }
    const folders = (await readdir(backups))
      .filter((name) => name.startsWith(`${TEAM_MODE_KEY_ID}-`))
      .sort()
      .reverse();
    for (const folder of folders) {
      const saved = join(backups, folder, LIBRARY_DIR);
      if (!(await exists(saved))) {
        continue;
      }
      for (const name of await readdir(saved)) {
        if (name.endsWith(TEAM_SUFFIX)) {
          await copyFile(
            join(saved, name),
            join(userDataDir, LIBRARY_DIR, name),
          );
        }
      }
    }
  },
};
