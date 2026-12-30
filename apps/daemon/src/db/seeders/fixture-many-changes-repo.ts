import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { git } from './fixture-changes-repo';

const FILES = 1_600;
const CHANGED = 900;
const STEPS = 3;

/** The branches of the pull requests a worktree of its own holds. */
export interface ManyChangesBranches {
  open: readonly string[];
  merged: string;
}

function write(dir: string, path: string, text: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

const pathOf = (index: number): string =>
  `apps/service-${index % 8}/src/module-${index % 40}/part-${index % 160}/handler-${index}.ts`;

const bodyOf = (index: number, edits: number): string =>
  Array.from({ length: 60 }, (_, line) =>
    line % 3 === 0 && line / 3 < edits
      ? `export const value${index}_${line} = compute(${line}, 'edited in step ${edits}');`
      : `export const value${index}_${line} = compute(${line});`,
  ).join('\n') + '\n';

function commitAll(dir: string, message: string): string {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', message]);
  return git(dir, ['rev-parse', 'HEAD']);
}

/**
 * A repository a team worked in for days: one large branch checked out in six
 * worktrees, each at its own point of it, a worktree per open pull request with
 * a reviewer's copy of the first, the worktree of a merged one, and files git
 * ignores in every way it can be told to. Returns the start and the worktrees.
 */
export function writeManyChangesRepo(
  dir: string,
  branches: ManyChangesBranches,
): { startSha: string; worktrees: string[] } {
  rmSync(dir, { recursive: true, force: true });
  rmSync(`${dir}-worktrees`, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  mkdirSync(`${dir}-worktrees`);
  const copies = realpathSync(`${dir}-worktrees`);
  git(dir, ['init', '-q', '-b', 'develop']);
  for (let index = 0; index < FILES; index += 1) {
    write(dir, pathOf(index), bodyOf(index, 0));
  }
  write(dir, '.gitignore', 'dist/\n*.log\n');
  write(dir, 'apps/service-0/.gitignore', '*.local\n');
  write(dir, 'dist/kept.js', 'export const kept = 1;\n');
  git(dir, ['add', '-A']);
  git(dir, ['add', '-f', 'dist/kept.js']);
  git(dir, ['commit', '-q', '-m', 'chore: start the services']);
  const startSha = git(dir, ['rev-parse', 'HEAD']);
  git(dir, [
    'remote',
    'add',
    'origin',
    'https://github.com/geniro-io/geniro-app.git',
  ]);
  const remote = (branch: string, sha: string): string =>
    git(dir, ['update-ref', `refs/remotes/origin/${branch}`, sha]);
  remote('develop', startSha);
  git(dir, [
    'symbolic-ref',
    'refs/remotes/origin/HEAD',
    'refs/remotes/origin/develop',
  ]);

  const worktrees: string[] = [];
  const worktree = (name: string, args: readonly string[]): string => {
    const path = join(copies, name);
    git(dir, [
      'worktree',
      'add',
      '-q',
      ...args.slice(0, -1),
      path,
      args.at(-1)!,
    ]);
    worktrees.push(path);
    return path;
  };

  const large = worktree('large', ['-b', 'local/large', startSha]);
  const steps = Array.from({ length: STEPS }, (_, step) => {
    for (let index = step; index < CHANGED; index += STEPS) {
      write(large, pathOf(index), bodyOf(index, 14));
    }
    return commitAll(large, `feat: move the handlers, step ${step + 1}`);
  });
  worktree('large-check', ['--detach', steps[2]!]);
  worktree('large-first', ['--detach', steps[1]!]);
  const cli = worktree('large-cli', ['-b', 'local/large-cli', steps[1]!]);
  const stage = worktree('large-stage', ['-b', 'local/large-stage', steps[2]!]);
  for (const [path, from, count] of [
    [cli, 1_000, 12],
    [stage, 1_100, 20],
  ] as const) {
    for (let index = from; index < from + count; index += 1) {
      write(path, pathOf(index), bodyOf(index, 4));
    }
    commitAll(path, 'feat: finish the part this copy was made for');
  }
  const edited = worktree('large-edits', ['--detach', steps[2]!]);
  for (let index = 1_200; index < 1_205; index += 1) {
    write(edited, pathOf(index), bodyOf(index, 2));
  }

  branches.open.forEach((branch, at) => {
    const path = worktree(`open-${at + 1}`, ['-b', branch, startSha]);
    for (let nth = 0; nth < 10 + at * 12; nth += 1) {
      write(path, pathOf(1_300 + at * 50 + nth), bodyOf(nth, 6));
    }
    const head = commitAll(path, 'feat: change the handlers of one service');
    remote(branch, head);
    if (at === 0) {
      worktree('open-1-review', ['--detach', head]);
    }
  });
  const merged = worktree('merged', ['-b', branches.merged, startSha]);
  for (let index = 1_500; index < 1_540; index += 1) {
    write(merged, pathOf(index), bodyOf(index, 8));
  }
  remote(branches.merged, commitAll(merged, 'fix: keep the handlers in line'));

  write(dir, 'dist/kept.js', 'export const kept = 2;\n');
  write(dir, 'notes.md', 'Check the copies before the review.\n');
  write(dir, '.git/info/exclude', 'scratch/\n');
  for (let index = 0; index < 60; index += 1) {
    write(dir, `dist/bundle-${index}.js`, bodyOf(index, 0));
    write(dir, `scratch/dump-${index}.txt`, bodyOf(index, 0));
    write(dir, `logs/run-${index}.log`, bodyOf(index, 0));
    write(dir, `apps/service-0/settings-${index}.local`, bodyOf(index, 0));
  }
  return { startSha, worktrees };
}
