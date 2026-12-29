import { createHash } from 'node:crypto';
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import type { FileMigration } from '../migrations.types';

/** Frozen with the migration, so a later rename of the store's own names cannot change what this step does. */
const PLUGINS_DIR = 'plugins';
const APPROVED_DIR = '.approved';
const MIGRATED_DIR = '.migrated';
const SUFFIX = '.plugin.yaml';
const MANIFEST = 'plugin.yaml';
const CURRENT = 'current';
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/;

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

/** The version of a folder holding this one manifest, as `pluginFilesHash` reads it. */
function folderHash(manifest: Buffer): string {
  const print = createHash('sha256').update(manifest).digest('hex');
  return createHash('sha256')
    .update(JSON.stringify([MANIFEST, print]))
    .digest('hex');
}

/** The file's bytes, or null for a name no plugin stands behind: a link to nothing, a folder. */
async function manifestAt(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if (['ENOENT', 'EISDIR'].includes((error as NodeJS.ErrnoException).code!)) {
      return null;
    }
    throw error;
  }
}

async function slugsOf(dir: string): Promise<string[]> {
  const names = await readdir(dir).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [] as string[];
    }
    throw error;
  });
  return names
    .filter((name) => name.endsWith(SUFFIX))
    .map((name) => name.slice(0, -SUFFIX.length))
    .filter((slug) => SLUG.test(slug));
}

/** `write` fills a folder under another name first, so one that stands is whole. */
async function putFolder(
  dir: string,
  write: (partial: string) => Promise<void>,
): Promise<void> {
  if (await exists(dir)) {
    return;
  }
  const partial = `${dir}.partial`;
  await rm(partial, { recursive: true, force: true });
  await mkdir(partial, { recursive: true });
  await write(partial);
  await rename(partial, dir);
}

/**
 * Moves every one-file plugin into a folder of its own: `<slug>.plugin.yaml`
 * becomes `<slug>/plugin.yaml`, and its approved copy
 * `.approved/<slug>/<hash>/plugin.yaml` with the `current` that names it. The
 * bytes are untouched, so an approved plugin is still approved and a changed one
 * still changed. Approved copies go first: cut short, a plugin is found as it was
 * or not yet at all, never without its approval. Every original is kept in
 * `plugins/.migrated/`, which `down` puts back, setting the folders aside.
 */
export const pluginFolders: FileMigration = {
  id: '0008-plugin-folders',
  kind: 'files',
  async up({ userDataDir }) {
    const plugins = join(userDataDir, PLUGINS_DIR);
    const approved = join(plugins, APPROVED_DIR);
    const migrated = join(plugins, MIGRATED_DIR);
    for (const slug of await slugsOf(approved)) {
      const from = join(approved, `${slug}${SUFFIX}`);
      const manifest = await manifestAt(from);
      if (manifest === null) {
        continue;
      }
      const hash = folderHash(manifest);
      await putFolder(join(approved, slug), async (partial) => {
        await mkdir(join(partial, hash));
        await writeFile(join(partial, hash, MANIFEST), manifest);
        await writeFile(join(partial, CURRENT), `${hash}\n`);
      });
      await mkdir(join(migrated, APPROVED_DIR), { recursive: true });
      await rename(from, join(migrated, APPROVED_DIR, `${slug}${SUFFIX}`));
    }
    for (const slug of await slugsOf(plugins)) {
      const from = join(plugins, `${slug}${SUFFIX}`);
      const manifest = await manifestAt(from);
      if (manifest === null) {
        continue;
      }
      await putFolder(join(plugins, slug), (partial) =>
        writeFile(join(partial, MANIFEST), manifest),
      );
      await mkdir(migrated, { recursive: true });
      await rename(from, join(migrated, `${slug}${SUFFIX}`));
    }
  },
  async down({ userDataDir }) {
    const plugins = join(userDataDir, PLUGINS_DIR);
    const migrated = join(plugins, MIGRATED_DIR);
    const at = Date.now();
    for (const [from, to] of [
      [migrated, plugins],
      [join(migrated, APPROVED_DIR), join(plugins, APPROVED_DIR)],
    ] as const) {
      for (const slug of await slugsOf(from)) {
        if (await exists(join(to, slug))) {
          await rename(join(to, slug), join(to, `${slug}.rolled-back-${at}`));
        }
        await rename(
          join(from, `${slug}${SUFFIX}`),
          join(to, `${slug}${SUFFIX}`),
        );
      }
    }
    await rm(migrated, { recursive: true, force: true });
  },
};
