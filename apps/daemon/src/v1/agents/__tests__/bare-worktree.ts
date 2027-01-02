import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function dirUnder(root: string, ...segments: string[]): string {
  const path = join(root, ...segments);
  mkdirSync(path, { recursive: true });
  return path;
}

export function worktreeUnder(
  root: string,
  repo: string,
  name: string,
): string {
  const tree = dirUnder(root, name);
  const gitdir = dirUnder(
    root,
    repo.slice(root.length + 1),
    '.git',
    'worktrees',
    name,
  );
  writeFileSync(join(tree, '.git'), `gitdir: ${gitdir}\n`);
  writeFileSync(join(gitdir, 'commondir'), '../..\n');
  writeFileSync(join(gitdir, 'gitdir'), `${join(tree, '.git')}\n`);
  return tree;
}
