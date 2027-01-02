import { execFileSync } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AuthorizedKeys } from './authorized-keys';

const USERS_OWN = [
  '# my keys',
  'ssh-ed25519 AAAAmine ann@laptop',
  '',
  'command="/bin/true" ssh-rsa AAAAother   two  spaces ',
];
const ONCE = {
  command: '/opt/geniro/bin/geniro accept',
  until: '20261229101500Z',
};
const MAC = {
  publicKey: 'ssh-ed25519 AAAAmac',
  keyId: 'a'.repeat(16),
  label: 'Geniro on Ann’s Mac',
  port: 47_617,
};

let home: string;
let path: string;
let keys: AuthorizedKeys;
const text = () => readFileSync(path, 'utf8');

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'geniro-home-'));
  path = join(home, '.ssh', 'authorized_keys');
  keys = new AuthorizedKeys(path);
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('AuthorizedKeys', () => {
  it('makes the file for its user alone, and holds each key to what it is for', () => {
    keys.allowOnce('ssh-ed25519 AAAAonce', ONCE);
    keys.allowMac(MAC);
    expect(text().trimEnd().split('\n')).toEqual([
      'restrict,command="/opt/geniro/bin/geniro accept",expiry-time="20261229101500Z" ssh-ed25519 AAAAonce geniro-once',
      expect.stringMatching(
        /^restrict,pty,port-forwarding,permitopen="127\.0\.0\.1:47617",permitopen="localhost:\*",permitlisten="127\.0\.0\.1:1",command="(?:[^"\\]|\\")+" ssh-ed25519 AAAAmac geniro-mac:a{16}:/,
      ),
    ]);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(dirname(path)).mode & 0o777).toBe(0o700);
    expect(keys.macs()).toEqual([{ keyId: MAC.keyId, label: MAC.label }]);
  });

  it('gives the Macs let in before the rights and the port of now, and touches nothing else', () => {
    keys.allowMac(MAC);
    const now = text().trimEnd();
    const before = now
      .replace(',pty,', ',')
      .replace(',permitopen="localhost:*"', '')
      .replace(':47617', ':40000');
    writeFileSync(path, [...USERS_OWN, before, ''].join('\n'));
    keys.renewMacs(MAC.port);
    expect(text()).toBe([...USERS_OWN, now, ''].join('\n'));
    const { ino } = statSync(path);
    keys.renewMacs(MAC.port);
    expect(statSync(path).ino).toBe(ino);
  });

  it('runs what a Mac asks for as before, and tells it which key let it in', () => {
    keys.allowMac(MAC);
    const [, forced = ''] = /command="((?:[^"\\]|\\")+)"/.exec(text()) ?? [];
    const run = (asked: string) =>
      execFileSync('/bin/sh', ['-c', forced.replaceAll('\\"', '"')], {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          SHELL: '/bin/sh',
          SSH_ORIGINAL_COMMAND: asked,
        },
      });
    expect(run('printf %s "$GENIRO_MAC_KEY"')).toBe(MAC.keyId);
    expect(run(`printf '%s|' 'two  words' "it's" '"$x"'`)).toBe(
      `two  words|it's|"$x"|`,
    );
  });

  it('leaves every line of the user’s own as it was, a last one without its end too', () => {
    mkdirSync(dirname(path));
    writeFileSync(path, USERS_OWN.join('\n'), { mode: 0o640 });
    keys.allowOnce('ssh-ed25519 AAAAonce', ONCE);
    keys.allowOnce('ssh-ed25519 AAAAnext', ONCE);
    keys.allowMac(MAC);
    expect(text().split('\n')).toHaveLength(USERS_OWN.length + 3);
    expect(keys.closeOnce()).toBe(true);
    expect(keys.closeOnce()).toBe(false);
    expect(keys.removeMac(MAC.keyId)).toBe(true);
    expect(keys.removeMac(MAC.keyId)).toBe(false);
    expect(text()).toBe(`${USERS_OWN.join('\n')}\n`);
    expect(statSync(path).mode & 0o777).toBe(0o640);
    expect(readdirSync(dirname(path))).toEqual(['authorized_keys']);
  });

  it('writes where a link leads and keeps the link', () => {
    mkdirSync(dirname(path));
    const kept = join(home, 'dotfiles-keys');
    writeFileSync(kept, 'ssh-ed25519 AAAAmine\n');
    symlinkSync(kept, path);
    keys.allowMac(MAC);
    expect(lstatSync(path).isSymbolicLink()).toBe(true);
    expect(readFileSync(kept, 'utf8')).toContain('AAAAmac');
  });
});
