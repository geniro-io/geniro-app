import { existsSync } from 'node:fs';
import {
  appendFile,
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { z } from 'zod';

import { READ_CONFIG } from '../git-safe-config';
import { neverSentOf } from '../key-files';
import { settingsFileMark } from '../settings-file-mark';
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

/** Those of `paths` that are such files and that no commit holds: being in the index says nothing of where they may go. */
export async function uncommittedLocalFiles(
  git: (args: string[]) => Promise<string>,
  head: string | null,
  paths: readonly string[],
): Promise<string[]> {
  const settings = paths.filter(isLocalFile);
  if (settings.length === 0 || head === null) {
    return settings;
  }
  const committed = new Set(
    splitZ(
      await git([
        '--literal-pathspecs',
        'ls-tree',
        '-z',
        '--name-only',
        head,
        '--',
        ...settings,
      ]),
    ),
  );
  return settings.filter((path) => !committed.has(path));
}

/** Under these no program looks for settings of the user's. */
const NOT_SETTINGS = ['.git', 'node_modules'];

export interface LocalFiles {
  /** What goes along when the user says so. */
  files: string[];
  /** What stays even then: more than goes beside a chat's code, or no plain file. */
  over: string[];
}

/** The files of the folder that a chat on another machine starts without unless the user lets them go. */
export async function localFilesOf({
  root,
  repository,
}: CodeFolder): Promise<LocalFiles> {
  const isNeverSent = neverSentOf(root);
  const found = (
    repository === null
      ? await envFilesUnder(root)
      : await unknownToGit(root, repository.head)
  )
    .filter((path) => !isNeverSent(path))
    .toSorted();
  const answer: LocalFiles = { files: [], over: [] };
  let room = MAX_FILES_BYTES;
  for (const path of found) {
    const stands = await lstat(join(root, path)).catch(() => null);
    if (
      stands?.isFile() === true &&
      stands.size <= room &&
      answer.files.length < MAX_FILES
    ) {
      room -= stands.size;
      answer.files.push(path);
    } else {
      answer.over.push(path);
    }
  }
  return answer;
}

async function unknownToGit(
  root: string,
  head: string | null,
): Promise<string[]> {
  const ask = (args: string[]) =>
    runGit(args, { cwd: root, config: READ_CONFIG });
  const list = (...more: string[]) =>
    runGit(
      [
        'ls-files',
        '--others',
        '-z',
        ...more,
        '--exclude-standard',
        '--',
        ':(glob)**/.env',
        ':(glob)**/.env.*',
        ...NOT_SETTINGS.map((name) => `:(exclude,glob)**/${name}/**`),
      ],
      { cwd: root, config: READ_CONFIG },
    ).then(splitZ);
  const includePath = join(root, WORKTREE_INCLUDE_FILE);
  const [staged, fresh, ignored, named] = await Promise.all([
    ask(['ls-files', '-z', '--cached']).then((said) =>
      uncommittedLocalFiles(ask, head, splitZ(said)),
    ),
    list(),
    list('--ignored'),
    existsSync(includePath) ? listWorktreeIncludePaths(root, includePath) : [],
  ]);
  return [
    ...new Set([
      ...staged,
      ...[...fresh, ...ignored].filter(isLocalFile),
      ...named,
    ]),
  ];
}

/** The same without git: a folder with a repository of its own is not part of this one. */
async function envFilesUnder(root: string, inside = ''): Promise<string[]> {
  const entries = await readdir(join(root, inside), {
    withFileTypes: true,
  }).catch(() => []);
  if (inside !== '' && entries.some(({ name }) => name === '.git')) {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries) {
    const path = inside === '' ? entry.name : `${inside}/${entry.name}`;
    if (entry.isDirectory() && !NOT_SETTINGS.includes(entry.name)) {
      found.push(...(await envFilesUnder(root, path)));
    } else if (!entry.isDirectory() && isLocalFile(path)) {
      found.push(path);
    }
  }
  return found;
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
export const localFilesSchema = z
  .array(localFileSchema)
  .max(MAX_FILES)
  .refine(
    (files) =>
      files.reduce((all, { data }) => all + (data.length * 3) / 4, 0) <=
      MAX_FILES_BYTES + 2 * MAX_FILES,
    'more settings files than go beside a chat',
  );
export type LocalFile = z.infer<typeof localFileSchema>;

/** Reads them to send; one that went or grew meanwhile is left out and named. */
export async function readLocalFiles(
  root: string,
  paths: readonly string[],
): Promise<{ files: LocalFile[]; left: string[] }> {
  const files: LocalFile[] = [];
  const left: string[] = [];
  let room = MAX_FILES_BYTES;
  for (const path of paths) {
    const found = await lstat(join(root, path)).catch(() => null);
    const data =
      found?.isFile() === true && found.size <= room
        ? await readFile(join(root, path))
        : null;
    if (found === null || data === null || data.length > room) {
      left.push(path);
      continue;
    }
    room -= data.length;
    files.push({
      path,
      mode: found.mode & 0o777,
      data: data.toString('base64'),
    });
  }
  return { files, left };
}

/**
 * Has git there pass them over: what hid them here can be a list of this
 * computer's own, and the project's list may change under the agent's hands.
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
  const known = new Set(
    (await readFile(exclude, 'utf8').catch(() => '')).split('\n'),
  );
  const lines = paths
    .filter((path) => !path.includes('\n'))
    .map((path) => `/${path.replace(/[\\*?[\] ]/gu, '\\$&')}`)
    .filter((line) => !known.has(line));
  if (lines.length > 0) {
    await mkdir(dirname(exclude), { recursive: true });
    await appendFile(exclude, `\n${lines.join('\n')}\n`);
  }
}

/** Lays them into a chat's folder, never over a file and never through a link that leads out of it. Answers the mark of each as it stands before the agent of a fresh folder came. */
export async function layLocalFiles(
  root: string,
  files: readonly LocalFile[],
  { isFresh }: { isFresh: boolean },
): Promise<Record<string, string>> {
  const laid: Record<string, string> = {};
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
    const bytes = Buffer.from(data, 'base64');
    try {
      await writeFile(target, bytes, { flag: 'wx', mode: 0o600 });
      laid[path] = settingsFileMark(bytes);
      await chmod(target, mode);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
      if (isFresh && (await lstat(target)).isFile()) {
        // The project's own there, copied along a moment ago.
        laid[path] = settingsFileMark(await readFile(target));
      }
    }
  }
  return laid;
}
