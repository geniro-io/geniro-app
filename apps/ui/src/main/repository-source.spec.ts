import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it } from 'vitest';

import {
  addressesOf,
  readRepositoryBase,
  readRepositorySource,
  repositoryKeyOf,
  withoutLogin,
} from './repository-source';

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
  root = mkdtempSync(join(tmpdir(), 'geniro-repository-source-'));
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

it('names the branch and the folder a chat starts from, with no login in the address', async () => {
  mkdirSync(join(work, 'apps', 'ui'), { recursive: true });

  expect(await readRepositorySource(join(work, 'apps', 'ui'))).toEqual({
    repositoryUrl: 'https://github.com/Acme/shelf.git',
    ref: 'main',
    pushed: true,
    folder: 'apps/ui',
  });
});

it('calls a branch published only when origin has every commit made here', async () => {
  commit('b');
  expect(await readRepositorySource(work)).toMatchObject({
    ref: 'main',
    pushed: false,
  });

  git(work, 'switch', '-qc', 'mine');
  expect(await readRepositorySource(work)).toMatchObject({
    ref: 'mine',
    pushed: false,
  });
});

it('starts a card from the default branch at origin, whatever is checked out here', async () => {
  git(work, 'remote', 'set-head', 'origin', 'main');
  git(work, 'switch', '-qc', 'mine');
  commit('b');

  expect(await readRepositoryBase(work)).toMatchObject({
    ref: 'main',
    pushed: true,
  });
});

it('starts a card from main at origin in a repository made here, which names no default branch', async () => {
  git(work, 'remote', 'set-head', 'origin', '--delete');

  expect(await readRepositoryBase(work)).toMatchObject({
    ref: 'main',
    pushed: true,
  });

  git(work, 'update-ref', '-d', 'refs/remotes/origin/main');
  expect(await readRepositoryBase(work)).toMatchObject({
    ref: null,
    pushed: false,
  });
});

it('finds no repository in a folder without one', async () => {
  expect(await readRepositorySource(root)).toMatchObject({
    repositoryUrl: null,
    ref: null,
    pushed: false,
  });
});

it.each([
  ['git@github.com:acme/shelf.git', 'git@github.com:acme/shelf.git'],
  [
    'ssh://git:pw@github.com:22/acme/shelf.git',
    'ssh://git@github.com:22/acme/shelf.git',
  ],
  ['https://token@gitlab.com/a/b/c.git', 'https://gitlab.com/a/b/c.git'],
  ['../origin.git', null],
  ['/srv/shelf.git', null],
  ['ext::sh -c touch% /tmp/x', null],
  [null, null],
])('tells another machine of the remote %s as %s', (remote, address) => {
  expect(withoutLogin(remote)).toBe(address);
});

it.each([
  [
    'the folder beside it that ends in .git',
    'git@git.example.test:projects/shelf',
    'git@git.example.test:projects/shelf.git',
  ],
  [
    'another port of one host',
    'https://git.example.test:8443/acme/shelf.git',
    'https://git.example.test:9443/acme/shelf.git',
  ],
  [
    'SSH on a port of its own',
    'https://git.example.test/acme/shelf.git',
    'ssh://git@git.example.test:2222/acme/shelf.git',
  ],
  [
    'another scheme on a host nobody vouches for',
    'https://git.example.test/acme/shelf.git',
    'git@git.example.test:acme/shelf.git',
  ],
  [
    'a name that differs in case there',
    'https://git.example.test/acme/Shelf.git',
    'https://git.example.test/acme/shelf.git',
  ],
  [
    'the folders of another user',
    'ann@git.example.test:shelf.git',
    'bob@git.example.test:shelf.git',
  ],
  [
    'a path from the home folder and one from the root',
    'git@git.example.test:projects/shelf.git',
    'ssh://git@git.example.test/projects/shelf.git',
  ],
])('never takes %s for the same repository', (_what, one, other) => {
  expect(repositoryKeyOf(one)).not.toBe(repositoryKeyOf(other));
  expect(addressesOf(one)).toEqual([one]);
});

it('knows an address of a host of the user’s own by its default port', () => {
  expect(repositoryKeyOf('https://Git.example.test:443/acme/shelf.git/')).toBe(
    repositoryKeyOf('https://git.example.test/acme/shelf.git'),
  );
});

it.each([
  [
    'from the home folder',
    'git@git.example.test:projects/shelf.git',
    'git@git.example.test:~/projects/shelf.git',
    'ssh://git@git.example.test/~/projects/shelf.git',
  ],
  [
    'from the root',
    'git@git.example.test:/srv/shelf.git',
    'ssh://git@git.example.test/srv/shelf.git',
    'ssh://git@git.example.test:22//srv/shelf.git',
  ],
])('knows a path %s however SSH writes it', (_from, one, ...others) => {
  for (const other of others) {
    expect(repositoryKeyOf(other)).toBe(repositoryKeyOf(one));
  }
});

it('knows one repository by any of its addresses', () => {
  const [first, ...rest] = [
    'git@github.com:Acme/shelf.git',
    'ssh://git@github.com:22/acme/shelf',
    'https://github.com/acme/shelf.git/',
  ].map(repositoryKeyOf);
  expect(rest).toEqual([first, first]);
  expect(addressesOf('https://github.com/acme/shelf')).toContain(
    'git@github.com:acme/shelf.git',
  );
});
