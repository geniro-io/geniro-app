import { createHash } from 'node:crypto';
import { constants, type Dirent } from 'node:fs';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readlink,
  rename,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { z } from 'zod';

import { atomicWrite } from '../../../utils/atomic-file';
import {
  PLUGIN_FILE_MAX_BYTES,
  PLUGIN_FILES_MAX,
  PLUGIN_FOLDER_MAX_BYTES,
  PLUGIN_MANIFEST,
} from '../plugins.types';

const IGNORED_NAME = '.DS_Store';
const MB = 1024 * 1024;

export interface PluginFolderFile {
  bytes: Buffer;
  executable: boolean;
}

/** A plugin's files by their path in the folder, `/` between names. */
export type PluginFiles = ReadonlyMap<string, PluginFolderFile>;

export interface PluginFolderReading {
  files: PluginFiles;
  hash: string;
  /** Why the folder cannot be a plugin's, whatever its files say. */
  error: string | null;
}

const sha256 = (bytes: Buffer | string): string =>
  createHash('sha256').update(bytes).digest('hex');

function hashOf(prints: ReadonlyMap<string, string>): string {
  const hash = createHash('sha256');
  for (const path of [...prints.keys()].sort()) {
    hash.update(JSON.stringify([path, prints.get(path)]));
  }
  return hash.digest('hex');
}

/** The version of a folder: its paths and their bytes, never their modes. */
export function pluginFilesHash(files: PluginFiles): string {
  return hashOf(
    new Map([...files].map(([path, { bytes }]) => [path, sha256(bytes)])),
  );
}

async function readRegular(path: string): Promise<PluginFolderFile | null> {
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    return stat.isFile()
      ? {
          bytes: await handle.readFile(),
          executable: (stat.mode & 0o111) !== 0,
        }
      : null;
  } finally {
    await handle.close();
  }
}

/**
 * Every file under `dir`, or null when there is no such folder. What may not be
 * in a plugin (a link, a device, too much) is named in `error` and still counts
 * into the hash, so a folder that changes never keeps its old version.
 */
export async function readPluginFolder(
  dir: string,
): Promise<PluginFolderReading | null> {
  const files = new Map<string, PluginFolderFile>();
  const prints = new Map<string, string>();
  let error: string | null = null;
  let total = 0;
  const refuse = (reason: string): void => {
    error ??= reason;
  };
  const visit = async (at: string, prefix: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(at, { withFileTypes: true });
    } catch (failure) {
      if (prefix === '') {
        throw failure;
      }
      refuse(`${prefix.slice(0, -1)}: cannot be read`);
      prints.set(prefix, 'unreadable');
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const entry of entries) {
      if (entry.name === IGNORED_NAME) {
        continue;
      }
      if (prints.size > PLUGIN_FILES_MAX) {
        return;
      }
      const path = `${prefix}${entry.name}`.normalize('NFC');
      const full = join(at, entry.name);
      if (entry.isDirectory()) {
        await visit(full, `${path}/`);
        continue;
      }
      if (entry.isSymbolicLink()) {
        prints.set(path, `link:${await readlink(full).catch(() => '')}`);
        refuse(`${path}: a symbolic link is not allowed in a plugin`);
        continue;
      }
      const stat = await lstat(full).catch(() => null);
      if (stat === null) {
        continue;
      }
      if (entry.isFile() && stat.size > PLUGIN_FILE_MAX_BYTES) {
        prints.set(path, `large:${stat.size}:${stat.mtimeMs}`);
        refuse(`${path}: larger than ${PLUGIN_FILE_MAX_BYTES / MB} MB`);
        continue;
      }
      const file = entry.isFile()
        ? await readRegular(full).catch(() => null)
        : null;
      if (file === null) {
        prints.set(path, 'special');
        refuse(`${path}: not a file that can be read`);
        continue;
      }
      total += file.bytes.length;
      files.set(path, file);
      prints.set(path, sha256(file.bytes));
    }
  };
  const root = await lstat(dir).catch(() => null);
  if (root === null) {
    return null;
  }
  if (!root.isDirectory()) {
    return {
      files,
      hash: hashOf(
        new Map([['', `link:${await readlink(dir).catch(() => '')}`]]),
      ),
      error: 'the plugin must be a folder of its own, not a link',
    };
  }
  await visit(dir, '');
  if (prints.size > PLUGIN_FILES_MAX) {
    refuse(`more than ${PLUGIN_FILES_MAX} files`);
  }
  if (total > PLUGIN_FOLDER_MAX_BYTES) {
    refuse(`more than ${PLUGIN_FOLDER_MAX_BYTES / MB} MB in all`);
  }
  if (!prints.has(PLUGIN_MANIFEST)) {
    refuse(`${PLUGIN_MANIFEST}: no such file`);
  }
  return { files, hash: hashOf(prints), error };
}

/** The paths of `before` and `after` with what became of each, by path. */
export function comparePluginFiles(
  before: PluginFiles | null,
  after: PluginFiles,
): { path: string; change: 'new' | 'changed' | 'removed' | 'unchanged' }[] {
  const paths = new Set([...after.keys(), ...(before?.keys() ?? [])]);
  return [...paths].sort().map((path) => {
    const old = before?.get(path);
    const now = after.get(path);
    return {
      path,
      change:
        now === undefined
          ? ('removed' as const)
          : old === undefined
            ? ('new' as const)
            : old.bytes.equals(now.bytes)
              ? ('unchanged' as const)
              : ('changed' as const),
    };
  });
}

/** Write `files` into `dir`, which may hold others already. */
/** A plugin's files on their way between two Geniros. */
export type PackedPluginFiles = {
  path: string;
  executable: boolean;
  data: string;
}[];

export function packedFiles(files: PluginFiles): PackedPluginFiles {
  return [...files].map(([path, { bytes, executable }]) => ({
    path,
    executable,
    data: bytes.toString('base64'),
  }));
}

const PackedPluginFilesSchema = z.array(
  z.object({
    path: z
      .string()
      .refine(
        (path) =>
          !path.includes('\\') &&
          !path.includes('\u0000') &&
          path
            .split('/')
            .every((name) => name !== '' && name !== '.' && name !== '..'),
        'leads out of its folder',
      ),
    executable: z.boolean(),
    data: z.base64(),
  }),
);

/** Read as a folder is, by the same limits: the other side is not taken at its word. */
export async function unpackedFiles(
  packed: PackedPluginFiles,
): Promise<PluginFolderReading> {
  const files = PackedPluginFilesSchema.parse(packed);
  const dir = await mkdtemp(join(tmpdir(), 'geniro-plugin-in-'));
  try {
    await copyPluginFiles(
      dir,
      new Map(
        files.map(({ path, executable, data }) => [
          path,
          { bytes: Buffer.from(data, 'base64'), executable },
        ]),
      ),
    );
    const read = await readPluginFolder(dir);
    if (read === null) {
      throw new Error('the files of a plugin were not written');
    }
    return read;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function copyPluginFiles(
  dir: string,
  files: PluginFiles,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  for (const [path, { bytes, executable }] of files) {
    const target = join(dir, path);
    await mkdir(dirname(target), { recursive: true });
    await atomicWrite(target, bytes);
    await chmod(target, executable ? 0o755 : 0o644);
  }
}

/**
 * Make `dir` hold exactly `files`. What is no longer named goes first: on a disk
 * that takes `App.js` and `app.js` for one file, going last would take the new
 * one, and a file cannot be written where a folder of its name still stands.
 */
export async function replacePluginFiles(
  dir: string,
  files: PluginFiles,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  const prune = async (at: string, prefix: string): Promise<boolean> => {
    let left = 0;
    for (const entry of await readdir(at, { withFileTypes: true })) {
      const path = `${prefix}${entry.name}`.normalize('NFC');
      const full = join(at, entry.name);
      if (entry.isDirectory()) {
        left += (await prune(full, `${path}/`)) ? 0 : 1;
      } else if (files.has(path) || entry.name === IGNORED_NAME) {
        left += files.has(path) || prefix === '' ? 1 : 0;
      } else {
        await rm(full, { force: true });
      }
    }
    if (left === 0 && prefix !== '') {
      await rm(at, { recursive: true, force: true });
      return true;
    }
    return false;
  };
  await prune(dir, '');
  await copyPluginFiles(dir, files);
}

async function setFolderModes(dir: string, mode: number): Promise<void> {
  if (mode & 0o200) {
    await chmod(dir, mode);
  }
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      await setFolderModes(join(dir, entry.name), mode);
    }
  }
  if (!(mode & 0o200)) {
    await chmod(dir, mode);
  }
}

/** Remove a folder, one written read-only included. */
export async function removePluginFolder(dir: string): Promise<void> {
  await setFolderModes(dir, 0o755).catch(() => undefined);
  await rm(dir, { recursive: true, force: true });
}

/** `files` as a folder nothing can write into, put in place whole. */
export async function writeReadOnlyPluginFolder(
  dir: string,
  files: PluginFiles,
): Promise<void> {
  const partial = `${dir}.partial`;
  await removePluginFolder(partial);
  await copyPluginFiles(partial, files);
  for (const [path, { executable }] of files) {
    await chmod(join(partial, path), executable ? 0o555 : 0o444);
  }
  await removePluginFolder(dir);
  await rename(partial, dir);
  await setFolderModes(dir, 0o555);
}
