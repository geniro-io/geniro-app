import { existsSync } from 'node:fs';
import {
  appendFile,
  chmod,
  lstat,
  mkdir,
  readFile,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { z } from 'zod';

import { READ_CONFIG } from '../git-safe-config';
import { neverSentOf } from '../key-files';
import {
  landsInWorktree,
  listWorktreeIncludePaths,
  WORKTREE_INCLUDE_FILE,
} from '../worktree-include';
import { askGit, runGit, splitZ } from './code-git';
import type { CodeFolder } from './code-store';

/** Beside the code, not instead of it: a folder of data is no local setting. */
const MAX_FILES_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 200;

const ENV_FILE = /^\.env(?:\..+)?$/u;
const ENV_SAMPLE = /\.(?:example|sample|template|dist|defaults?)$/u;

/** A file of settings and keys that git does not hold: it travels only when the user said so. */
export function isLocalFile(path: string): boolean {
  const name = basename(path);
  return ENV_FILE.test(name) && !ENV_SAMPLE.test(name);
}

/** The files of the folder that a chat on another machine starts without unless the user lets them go. */
export async function localFilesOf({
  root,
  repository,
}: CodeFolder): Promise<string[]> {
  if (repository === null) {
    return existsSync(join(root, '.env')) ? ['.env'] : [];
  }
  const list = (...more: string[]) =>
    runGit(['ls-files', '--others', '-z', ...more], {
      cwd: root,
      config: READ_CONFIG,
    }).then(splitZ);
  const includePath = join(root, WORKTREE_INCLUDE_FILE);
  const [fresh, ignored, named] = await Promise.all([
    list('--exclude-standard'),
    list('--ignored', '--exclude-standard', '--directory'),
    existsSync(includePath) ? listWorktreeIncludePaths(root, includePath) : [],
  ]);
  const isNeverSent = neverSentOf(root);
  return [...new Set([...[...fresh, ...ignored].filter(isLocalFile), ...named])]
    .filter((path) => !isNeverSent(path))
    .toSorted();
}

const localFileSchema = z.strictObject({
  path: z
    .string()
    .min(1)
    .max(1_000)
    .refine(
      (path) =>
        path
          .split('/')
          .every(
            (part) =>
              part !== '' &&
              part !== '.' &&
              part !== '..' &&
              part.toLowerCase() !== '.git',
          ),
      'not a file of the folder',
    ),
  mode: z.number().int().min(0).max(0o777),
  data: z.base64(),
});
export const localFilesSchema = z.array(localFileSchema).max(MAX_FILES);
export type LocalFile = z.infer<typeof localFileSchema>;

/** Reads them to send; what is too much or no plain file is left out and named. */
export async function readLocalFiles(
  root: string,
  paths: readonly string[],
): Promise<{ files: LocalFile[]; left: string[] }> {
  const files: LocalFile[] = [];
  const left: string[] = [];
  let room = MAX_FILES_BYTES;
  for (const path of paths) {
    const found = await lstat(join(root, path)).catch(() => null);
    if (
      found?.isFile() !== true ||
      found.size > room ||
      files.length === MAX_FILES
    ) {
      left.push(path);
      continue;
    }
    room -= found.size;
    files.push({
      path,
      mode: found.mode & 0o777,
      data: await readFile(join(root, path), 'base64'),
    });
  }
  return { files, left };
}

/**
 * Keeps them out of every commit there: what hid them from git here can be a
 * list of this computer's own, which no repository brings along.
 */
async function hideFromGit(
  root: string,
  paths: readonly string[],
): Promise<void> {
  const exclude = await askGit(
    ['rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'],
    { cwd: root, config: READ_CONFIG },
  );
  if (exclude === null || paths.length === 0) {
    return;
  }
  const ignored = new Set(
    splitZ(
      await runGit(['check-ignore', '-z', '--stdin'], {
        cwd: root,
        config: READ_CONFIG,
        input: `${paths.join('\0')}\0`,
        answers: [0, 1],
      }),
    ),
  );
  const lines = paths
    .filter((path) => !ignored.has(path) && !path.includes('\n'))
    .map((path) => `/${path.replace(/[\\*?[\] ]/gu, '\\$&')}\n`);
  if (lines.length > 0) {
    await mkdir(dirname(exclude), { recursive: true });
    await appendFile(exclude, `\n${lines.join('')}`);
  }
}

/** Lays them into a chat's folder, never over a file and never through a link that leads out of it. */
export async function layLocalFiles(
  root: string,
  files: readonly LocalFile[],
): Promise<void> {
  await hideFromGit(
    root,
    files.map(({ path }) => path),
  );
  for (const { path, mode, data } of files) {
    const target = join(root, path);
    const folder = dirname(target);
    if (!landsInWorktree(root, folder)) {
      continue;
    }
    await mkdir(folder, { recursive: true });
    try {
      await writeFile(target, Buffer.from(data, 'base64'), {
        flag: 'wx',
        mode: 0o600,
      });
      await chmod(target, mode);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
    }
  }
}
