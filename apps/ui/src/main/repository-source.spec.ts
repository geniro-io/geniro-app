import { expect, it } from 'vitest';

import {
  addressesOf,
  repositoryKeyOf,
  withoutLogin,
} from './repository-source';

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
