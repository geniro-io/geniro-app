import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { isWithin } from './readable-path';

/**
 * The folders a script may read: the turn's own folder, then every other
 * worktree of its git repository (the main checkout and each linked one), all
 * as real paths. Read off the repository's own files — the daemon runs no git.
 */
export async function scriptReadRoots(
  folder: string | null,
): Promise<string[]> {
  if (folder === null) {
    return [];
  }
  const own = await realpath(folder).catch(() => null);
  if (own === null) {
    return [];
  }
  const roots = [own];
  for (const worktree of await repositoryWorktrees(own)) {
    if (!roots.some((root) => isWithin(root, worktree))) {
      roots.push(worktree);
    }
  }
  return roots;
}

async function repositoryWorktrees(folder: string): Promise<string[]> {
  const gitDir = await gitDirOf(folder);
  if (gitDir === null) {
    return [];
  }
  const commonDir = await commonDirOf(gitDir);
  const found: string[] = [];
  if (basename(commonDir) === '.git') {
    found.push(dirname(commonDir));
  }
  const linked = await readdir(join(commonDir, 'worktrees')).catch(() => []);
  for (const name of linked) {
    const pointer = await readFile(
      join(commonDir, 'worktrees', name, 'gitdir'),
      'utf8',
    ).catch(() => null);
    if (pointer !== null && pointer.trim() !== '') {
      found.push(dirname(pointer.trim()));
    }
  }
  const real = await Promise.all(
    found.map((path) => realpath(path).catch(() => null)),
  );
  return real.filter((path): path is string => path !== null);
}

/** The folder holding the `.git` that serves `folder` — its worktree's root — or null outside a repository. */
export async function worktreeRootOf(folder: string): Promise<string | null> {
  for (let dir = folder; ; dir = dirname(dir)) {
    if ((await stat(join(dir, '.git')).catch(() => null)) !== null) {
      return dir;
    }
    if (dirname(dir) === dir) {
      return null;
    }
  }
}

/** The `.git` directory serving `folder`: its own, or the one a linked worktree's `.git` file names. */
async function gitDirOf(folder: string): Promise<string | null> {
  const root = await worktreeRootOf(folder);
  if (root === null) {
    return null;
  }
  const dot = join(root, '.git');
  if ((await stat(dot)).isDirectory()) {
    return dot;
  }
  const text = await readFile(dot, 'utf8').catch(() => '');
  const pointer = /^gitdir:\s*(.+)$/m.exec(text)?.[1]?.trim();
  return pointer === undefined ? null : resolve(root, pointer);
}

async function commonDirOf(gitDir: string): Promise<string> {
  const common = await readFile(join(gitDir, 'commondir'), 'utf8').catch(
    () => null,
  );
  return common === null ? gitDir : resolve(gitDir, common.trim());
}
