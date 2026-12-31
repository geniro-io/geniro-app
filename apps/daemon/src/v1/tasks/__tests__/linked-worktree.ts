import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** A worktree of `repo` at `tree`, laid out as `git worktree add` writes it. */
export function linkWorktree(
  repo: string,
  tree: string,
  head = 'ref: refs/heads/geniro/task\n',
): string {
  const gitdir = join(repo, '.git', 'worktrees', basename(tree));
  mkdirSync(tree, { recursive: true });
  mkdirSync(gitdir, { recursive: true });
  writeFileSync(join(tree, '.git'), `gitdir: ${gitdir}\n`);
  writeFileSync(join(gitdir, 'commondir'), '../..\n');
  writeFileSync(join(gitdir, 'gitdir'), `${join(tree, '.git')}\n`);
  writeFileSync(join(gitdir, 'HEAD'), head);
  return tree;
}
