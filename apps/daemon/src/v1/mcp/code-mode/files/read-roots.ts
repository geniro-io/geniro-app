import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { repositoryRootOf } from '../../../agents/utils/repository-root';
import { isWithin } from './readable-path';

/** Which of these folders the run's own tool calls name (`RunNamedPathsService.named`). */
export type NamedByRun = (candidates: string[]) => Promise<string[]>;

/**
 * The folders a script may read, as real paths: the turn's own folder, then
 * each other worktree of its repository — the main checkout or a linked one —
 * that the run's own tool calls name, the one record of which worktrees are
 * this thread's. Read off the repository's files; the daemon runs no git.
 */
export async function scriptReadRoots(
  folder: string | null,
  namedByRun: NamedByRun,
): Promise<string[]> {
  const own = folder === null ? null : await realpath(folder).catch(() => null);
  if (own === null) {
    return [];
  }
  const candidates = (await repositoryWorktrees(own)).filter(
    (worktree) => !isWithin(own, worktree) && !isWithin(worktree, own),
  );
  return candidates.length === 0
    ? [own]
    : [own, ...(await namedByRun(candidates))];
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

/**
 * Every worktree of the repository `folder` is in, the main checkout first —
 * a linked one kept only when its own `.git` leads back to that checkout
 * (`repositoryRootOf`), so a stray entry under `.git/worktrees` adds nothing.
 */
async function repositoryWorktrees(folder: string): Promise<string[]> {
  if ((await worktreeRootOf(folder)) === null) {
    return [];
  }
  const main = await repositoryRootOf(folder);
  const entries = await readdir(join(main, '.git', 'worktrees')).catch(
    (): string[] => [],
  );
  const linked = await Promise.all(
    entries.map(async (name) => {
      const pointer = (
        await readFile(
          join(main, '.git', 'worktrees', name, 'gitdir'),
          'utf8',
        ).catch(() => '')
      ).trim();
      if (pointer === '') {
        return null;
      }
      const worktree = await realpath(dirname(pointer)).catch(() => null);
      return worktree !== null && (await repositoryRootOf(worktree)) === main
        ? worktree
        : null;
    }),
  );
  return [main, ...linked.filter((path): path is string => path !== null)];
}
