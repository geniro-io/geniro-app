import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { isWithinDirectory } from './path-within';
import { repositoryRootOf } from './repository-root';

/** Which of these folders the run's own tool calls name (`RunNamedPathsService.named`). */
export type NamedByRun = (candidates: string[]) => Promise<string[]>;

/** Top-level folders a system may keep as links (macOS: `/tmp`, `/var` → `/private/…`). */
const SYSTEM_LINKED_FOLDERS = ['/tmp', '/var'];

interface Worktree {
  real: string;
  /** The path as the repository's own files recorded it. */
  recorded: string;
}

/**
 * The folders a script may read, as real paths: the turn's own folder, then
 * each other worktree of its repository — the main checkout or a linked one —
 * that the run's own tool calls name, the one record of which worktrees are
 * this thread's. A call may have named a worktree through a link (`/tmp/…`
 * for `/private/tmp/…`), so each is asked about under every name it goes by.
 * Read off the repository's files; the daemon runs no git.
 */
export async function scriptReadRoots(
  folder: string | null,
  namedByRun: NamedByRun,
): Promise<string[]> {
  const own = folder === null ? null : await realpath(folder).catch(() => null);
  if (own === null || folder === null) {
    return [];
  }
  const worktrees = (await repositoryWorktrees(own)).filter(
    ({ real }) =>
      !isWithinDirectory(real, own) && !isWithinDirectory(own, real),
  );
  if (worktrees.length === 0) {
    return [own];
  }
  const links = await linkedAncestors([folder, ...SYSTEM_LINKED_FOLDERS]);
  const realOf = new Map<string, string>();
  for (const { real, recorded } of worktrees) {
    for (const name of [real, recorded, ...linkedNames(real, links)]) {
      realOf.set(name, real);
    }
  }
  const named = new Set(
    (await namedByRun([...realOf.keys()])).map((name) => realOf.get(name)),
  );
  return [
    own,
    ...worktrees.map(({ real }) => real).filter((real) => named.has(real)),
  ];
}

/** Each ancestor of these paths that is a link, with the real folder it leads to. */
async function linkedAncestors(
  paths: readonly string[],
): Promise<{ real: string; given: string }[]> {
  const found = new Map<string, string>();
  for (const path of paths) {
    for (let dir = path; dirname(dir) !== dir; dir = dirname(dir)) {
      const real = await realpath(dir).catch(() => dir);
      if (real !== dir && !found.has(dir)) {
        found.set(dir, real);
      }
    }
  }
  return [...found].map(([given, real]) => ({ given, real }));
}

/** The other names a real path goes by through those links. */
function linkedNames(
  real: string,
  links: readonly { real: string; given: string }[],
): string[] {
  return links
    .filter((link) => isWithinDirectory(real, link.real))
    .map((link) => `${link.given}${real.slice(link.real.length)}`);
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
async function repositoryWorktrees(folder: string): Promise<Worktree[]> {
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
      const recorded = dirname(pointer);
      const real = await realpath(recorded).catch(() => null);
      return real !== null && (await repositoryRootOf(real)) === main
        ? { real, recorded }
        : null;
    }),
  );
  return [
    { real: main, recorded: main },
    ...linked.filter((worktree): worktree is Worktree => worktree !== null),
  ];
}
