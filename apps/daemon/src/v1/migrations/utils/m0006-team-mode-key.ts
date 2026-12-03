import { copyFile, lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isMap, parseDocument } from 'yaml';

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
 * Removes the top-level `mode` key (`lead` | `relay`) from every team file
 * directly under the library, after copying the file into the migration's
 * backup folder. The document is edited in place, so comments and key order
 * survive. A file that does not parse, is not a map or has no `mode` is left
 * alone. `down` copies every backup's files back, the earliest copy of each
 * file last.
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
      const doc = parseDocument(await readFile(path, 'utf8'));
      if (doc.errors.length > 0 || !isMap(doc.contents) || !doc.has(MODE_KEY)) {
        continue;
      }
      context.backup(path);
      doc.delete(MODE_KEY);
      await atomicWrite(path, doc.toString());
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
