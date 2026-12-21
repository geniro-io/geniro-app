import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, it } from 'node:test';

import { standHomeDir, worktreeKey } from '../lib.mjs';

const STOP = join(dirname(fileURLToPath(import.meta.url)), '..', 'stop.mjs');

describe('stop.mjs and the login links of a stand that never recorded a start', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'stand stop ')));
  const sandboxTmp = join(root, 'tmp');
  const main = join(root, 'main checkout');
  const linked = join(root, 'linked worktree');
  const fakeMac = join(root, 'mac');
  const git = (cwd, ...args) =>
    execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
  mkdirSync(sandboxTmp);
  mkdirSync(join(fakeMac, 'Library', 'Keychains'), { recursive: true });
  writeFileSync(
    join(fakeMac, 'Library', 'Keychains', 'login.keychain-db'),
    'secret',
  );
  execFileSync('git', ['init', '-q', main]);
  git(
    main,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'init',
  );
  git(main, 'worktree', 'add', '-q', '--detach', linked);
  const profile = join(
    sandboxTmp,
    'geniro-stands',
    `${worktreeKey(linked)}-slot0`,
  );
  const keychains = join(standHomeDir(profile), 'Library', 'Keychains');
  after(() => {
    chmodSync(join(standHomeDir(profile), 'Library'), 0o700);
    rmSync(root, { recursive: true, force: true });
  });

  const stop = () =>
    spawnSync(process.execPath, [STOP, linked], {
      env: { ...process.env, TMPDIR: sandboxTmp },
      encoding: 'utf8',
    });
  const leaveLink = () => {
    mkdirSync(dirname(keychains), { recursive: true });
    symlinkSync(join(fakeMac, 'Library', 'Keychains'), keychains);
  };

  it('removes the links of the default profile of the worktree, and only the links', () => {
    leaveLink();
    const result = stop();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(existsSync(keychains), false);
    assert.equal(
      lstatSync(
        join(fakeMac, 'Library', 'Keychains', 'login.keychain-db'),
      ).isFile(),
      true,
    );
    assert.match(result.stdout, /"loginsLeft":\[\]/);
  });

  it('exits 1 and names the profile when a link cannot be removed', () => {
    leaveLink();
    chmodSync(dirname(keychains), 0o500);
    try {
      const result = stop();
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stderr, /could not remove the login links/);
      assert.equal(lstatSync(keychains).isSymbolicLink(), true);
    } finally {
      chmodSync(dirname(keychains), 0o700);
      rmSync(keychains, { force: true });
    }
  });
});
