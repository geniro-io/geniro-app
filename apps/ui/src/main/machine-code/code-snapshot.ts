import { existsSync } from 'node:fs';
import { copyFile, lstat, rm, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';

import { READ_CONFIG, readSafeConfig } from '../git-safe-config';
import { neverSentOf } from '../key-files';
import { runGit, splitZ } from './code-git';
import type { CodeFolder, CodeStore } from './code-store';
import { isLocalFile, uncommittedLocalFiles } from './local-files';

/** More than this is a build nobody told git to ignore, not work. */
export const MAX_UNCOMMITTED_BYTES = 500 * 1024 * 1024;

/** The other machine may not have a file git-lfs only points at, so the file itself is taken. */
const WHOLE_LFS_FILES: readonly string[] = [
  '-c',
  'filter.lfs.clean=',
  '-c',
  'filter.lfs.process=',
  '-c',
  'filter.lfs.required=false',
];
const GITLINK = '160000';

export interface Snapshot {
  /** The commit the folder stands on; null before the first one and outside a repository. */
  head: string | null;
  /** The folder as it is, new files included. */
  tree: string;
  /** {@link tree} as a commit on `head`; null when nothing is uncommitted. */
  work: string | null;
  /** Repositories inside the folder: git keeps them apart, so they are not in it. */
  nested: string[];
  /** Files of settings and keys, which are not in it either; of one that is in the last commit, that version is. */
  local: string[];
}

/** What git goes by in the folder, both ways: a file is written as it was read. */
export async function folderConfig(folder: CodeFolder): Promise<string[]> {
  const safe =
    folder.repository === null
      ? READ_CONFIG
      : await readSafeConfig(folder.root);
  if (safe === null) {
    throw new Error(`git could not read ${folder.root}`);
  }
  return [...safe, '-c', 'core.splitIndex=false', ...WHOLE_LFS_FILES];
}

/** How git is run in the folder with `store`'s own index, writing nothing into the user's repository. */
export function inFolder(folder: CodeFolder, store: CodeStore) {
  return {
    cwd: folder.root,
    env: {
      GIT_INDEX_FILE: join(store.dir, 'folder.index'),
      GIT_OBJECT_DIRECTORY: join(store.dir, 'objects'),
      GIT_OPTIONAL_LOCKS: '0',
      ...(folder.repository === null
        ? { GIT_DIR: store.dir, GIT_WORK_TREE: folder.root }
        : {}),
    },
  };
}

/**
 * The folder with everything not committed in it, as a commit in `store`. The
 * user's index and files are only read.
 */
export async function snapshotOf(
  folder: CodeFolder,
  store: CodeStore,
  /** Files that were laid here beside the code. */
  apart: readonly string[] = [],
): Promise<Snapshot> {
  const config = await folderConfig(folder);
  const { cwd, env } = inFolder(folder, store);
  const git = (args: string[], input?: string) =>
    runGit(args, {
      cwd,
      env,
      config,
      ...(input === undefined ? {} : { input }),
    });

  await rm(env.GIT_INDEX_FILE, { force: true });
  if (folder.repository !== null && existsSync(folder.repository.index)) {
    // git takes a file changed after the index was written for unchanged when the index looks newer than it is.
    const written = Math.floor(
      (await stat(folder.repository.index)).mtimeMs / 1000,
    );
    await copyFile(folder.repository.index, env.GIT_INDEX_FILE);
    await utimes(env.GIT_INDEX_FILE, written, written);
  }
  const [changed, untracked, staged] = await Promise.all([
    git(['ls-files', '-z', '--modified', '--deleted']).then(splitZ),
    git(['ls-files', '-z', '--others', '--exclude-standard']).then(splitZ),
    git(['ls-files', '-z', '--stage']).then(splitZ),
  ]);
  const links = new Set(
    staged
      .filter((entry) => entry.startsWith(GITLINK))
      .map((entry) => entry.slice(entry.indexOf('\t') + 1)),
  );
  const nested = untracked.filter((path) => path.endsWith('/'));
  const beside = new Set(apart);
  const isNeverSent = neverSentOf(folder.root);
  const isBeside = (path: string): boolean =>
    beside.has(path) || isNeverSent(path);
  const head = folder.repository?.head ?? null;
  const local = [
    ...new Set([
      ...(await uncommittedLocalFiles(git, head, pathsOf(staged))),
      ...untracked.filter((path) => isLocalFile(path) || isBeside(path)),
      ...pathsOf(staged).filter(isBeside),
    ]),
  ];
  const stays = new Set(local);
  const taken = [
    ...new Set([
      ...changed.filter((path) => !links.has(path)),
      ...untracked.filter((path) => !path.endsWith('/')),
    ]),
  ].filter((path) => !stays.has(path));
  const added =
    head === null
      ? []
      : splitZ(
          await git(['diff-index', '--cached', '--name-only', '-z', head]),
        );
  await refuseTooMuch(cwd, [...new Set([...taken, ...added])]);
  if (taken.length > 0) {
    await git(
      ['update-index', '--add', '--remove', '--replace', '-z', '--stdin'],
      `${taken.join('\0')}\0`,
    );
  }
  await asCommitted(
    git,
    head,
    pathsOf(staged).filter((path) => stays.has(path)),
  );
  const tree = (await git(['write-tree'])).trim();
  return {
    head,
    tree,
    work:
      head !== null && (await store.treeOf(head)) === tree
        ? null
        : await store.commit(tree, head, 'Work not committed yet'),
    nested: nested.map((path) => path.slice(0, -1)),
    local,
  };
}

function pathsOf(staged: readonly string[]): string[] {
  return staged.map((entry) => entry.slice(entry.indexOf('\t') + 1));
}

/** Puts paths of the index back to what the last commit has of them, or out of it. */
async function asCommitted(
  git: (args: string[], input?: string) => Promise<string>,
  head: string | null,
  paths: readonly string[],
): Promise<void> {
  if (paths.length === 0) {
    return;
  }
  const committed =
    head === null
      ? []
      : splitZ(
          await git([
            '--literal-pathspecs',
            'ls-tree',
            '-z',
            head,
            '--',
            ...paths,
          ]),
        ).map((line) => line.replace(/^(\d+) \w+ (\w+)\t/u, '$1 $2\t'));
  await git(
    ['update-index', '-z', '--index-info'],
    [
      ...paths.map((path) => `0 ${'0'.repeat(40)}\t${path}`),
      ...committed,
      '',
    ].join('\0'),
  );
}

async function refuseTooMuch(
  root: string,
  paths: readonly string[],
): Promise<void> {
  let all = 0;
  let largest = { path: '', size: 0 };
  for (const path of paths) {
    const size = (await lstat(join(root, path)).catch(() => null))?.size ?? 0;
    all += size;
    if (size > largest.size) {
      largest = { path, size };
    }
  }
  if (all > MAX_UNCOMMITTED_BYTES) {
    const megabytes = (bytes: number) => Math.round(bytes / 1024 / 1024);
    throw new Error(
      `${megabytes(all)} MB here are not committed, more than the ${megabytes(MAX_UNCOMMITTED_BYTES)} MB a chat can take along. The largest file is ${largest.path}, ${megabytes(largest.size)} MB. Commit it, or have git ignore it`,
    );
  }
}
