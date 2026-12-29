import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it } from 'vitest';

import { readCloudBase, readCloudSource, webAddressOf } from './cloud-source';

let root: string;
let work: string;

function git(cwd: string, ...args: string[]): void {
  execFileSync(
    'git',
    ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args],
    { cwd, stdio: 'ignore' },
  );
}

function commit(name: string): void {
  writeFileSync(join(work, name), name);
  git(work, 'add', name);
  git(work, 'commit', '-qm', name);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'geniro-cloud-source-'));
  work = join(root, 'work');
  git(root, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
  git(root, 'clone', '-q', 'origin.git', 'work');
  git(work, 'checkout', '-qB', 'main');
  commit('a');
  git(work, 'push', '-q', '-u', 'origin', 'main');
  git(
    work,
    'remote',
    'set-url',
    'origin',
    'https://me:secret@github.com/Acme/shelf.git',
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('says which commits and files stay on this Mac, and leaves the login of the remote out', async () => {
  commit('b');
  writeFileSync(join(work, 'c'), 'c');
  writeFileSync(join(work, 'd'), 'd');

  expect(await readCloudSource(work)).toEqual({
    repositoryUrl: 'https://github.com/Acme/shelf',
    ref: 'main',
    pushed: true,
    unpushedCommits: 1,
    dirtyFiles: 2,
  });
});

it('reads a branch that was never pushed as one the cloud cannot start from, and a card starts from the default branch', async () => {
  git(work, 'remote', 'set-head', 'origin', 'main');
  git(work, 'switch', '-qc', 'mine');

  expect(await readCloudSource(work)).toMatchObject({
    ref: 'mine',
    pushed: false,
  });
  expect(await readCloudBase(work)).toEqual({
    repositoryUrl: 'https://github.com/Acme/shelf',
    ref: 'main',
    pushed: true,
  });
});

it('names no branch for a card when origin does not say which is its default', async () => {
  git(work, 'remote', 'set-head', 'origin', '--delete');
  git(work, 'branch', '-q', 'develop');
  git(work, 'update-ref', 'refs/remotes/origin/develop', 'develop');

  expect(await readCloudBase(work)).toMatchObject({ ref: null, pushed: false });

  git(work, 'remote', 'set-head', 'origin', 'develop');
  expect(await readCloudBase(work)).toMatchObject({
    ref: 'develop',
    pushed: true,
  });
});

it('finds no repository in a folder without one', async () => {
  expect(await readCloudSource(root)).toMatchObject({
    repositoryUrl: null,
    ref: null,
    pushed: false,
  });
});

it.each([
  ['git@github.com:acme/shelf.git', 'https://github.com/acme/shelf'],
  ['ssh://git@github.com:22/acme/shelf.git', 'https://github.com/acme/shelf'],
  ['https://token@gitlab.com/a/b/c.git/', 'https://gitlab.com/a/b/c'],
  ['../origin.git', null],
  ['/srv/shelf.git', null],
  [null, null],
])('reads the remote %s as %s', (remote, address) => {
  expect(webAddressOf(remote)).toBe(address);
});
