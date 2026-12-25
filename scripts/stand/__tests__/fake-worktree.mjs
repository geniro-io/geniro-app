import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ELECTRON = `#!/bin/sh
echo '{}'
`;

/** A linked git worktree holding just what boot.mjs checks, with `vite` as its electron-vite entry. */
export function fakeWorktree(temp, vite) {
  const main = join(temp, 'repo');
  const worktree = join(temp, 'wt');
  const git = (...args) =>
    execFileSync('git', ['-C', main, ...args], { stdio: 'ignore' });
  mkdirSync(main);
  git('init', '-q');
  git(
    '-c',
    'user.email=t@example.com',
    '-c',
    'user.name=t',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'init',
  );
  git('worktree', 'add', '-q', '--detach', worktree);
  const viteEntry = join(
    worktree,
    'node_modules',
    'electron-vite',
    'bin',
    'electron-vite.js',
  );
  const electron = join(
    worktree,
    'node_modules',
    'electron',
    'dist',
    'Electron.app',
    'Contents',
    'MacOS',
    'Electron',
  );
  for (const dir of [
    join(viteEntry, '..'),
    join(electron, '..'),
    join(worktree, 'apps', 'daemon', 'dist'),
    join(worktree, 'apps', 'ui'),
  ]) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(viteEntry, vite);
  writeFileSync(electron, ELECTRON);
  chmodSync(electron, 0o755);
  writeFileSync(join(worktree, 'apps', 'daemon', 'dist', 'main.js'), '');
  return worktree;
}
