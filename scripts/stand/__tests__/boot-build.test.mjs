import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { fakeWorktree } from './fake-worktree.mjs';

const BOOT = fileURLToPath(new URL('../boot.mjs', import.meta.url));

/** `turbo run build` that writes the output of each filtered workspace, as the real builds do. */
const TURBO = `
const { mkdirSync, writeFileSync } = require('node:fs');
const { dirname } = require('node:path');
const outputs = {
  '--filter=@geniro/daemon': 'apps/daemon/dist/main.js',
  '--filter=@geniro/ui': 'apps/ui/out/main/index.js',
};
for (const arg of process.argv) {
  if (outputs[arg]) {
    mkdirSync(dirname(outputs[arg]), { recursive: true });
    writeFileSync(outputs[arg], 'rebuilt');
  }
}
`;

/** `pnpm` that fails the seed, the first step after the builds, so no app starts. */
const PNPM = '#!/bin/sh\nexit 1\n';
/** No port listener, so a slot reads free whatever stands this Mac runs. */
const LSOF = '#!/bin/sh\nexit 1\n';

describe('what a boot rebuilds before it starts the stand', () => {
  let temp;
  let worktree;
  let daemonDist;
  let appOut;

  before(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'boot-build-')));
    worktree = fakeWorktree(temp, '');
    daemonDist = join(worktree, 'apps', 'daemon', 'dist', 'main.js');
    appOut = join(worktree, 'apps', 'ui', 'out', 'main', 'index.js');
    const turbo = join(worktree, 'node_modules', 'turbo', 'bin');
    mkdirSync(turbo, { recursive: true });
    writeFileSync(join(turbo, 'turbo'), TURBO);
    mkdirSync(join(temp, 'bin'));
    writeFileSync(join(temp, 'bin', 'pnpm'), PNPM, { mode: 0o755 });
    writeFileSync(join(temp, 'bin', 'lsof'), LSOF, { mode: 0o755 });
  });

  after(() => rmSync(temp, { recursive: true, force: true }));

  const bootUpToSeed = (...options) => {
    writeFileSync(daemonDist, 'stale');
    rmSync(join(worktree, 'apps', 'ui', 'out'), {
      recursive: true,
      force: true,
    });
    const { stdout } = spawnSync(
      process.execPath,
      [BOOT, worktree, '--seed', 'fixtures', ...options],
      {
        env: {
          ...process.env,
          TMPDIR: temp,
          PATH: `${join(temp, 'bin')}:${process.env.PATH}`,
        },
        encoding: 'utf8',
      },
    );
    assert.equal(
      JSON.parse(stdout.trim().split('\n').at(-1)).error,
      'the seed failed',
    );
  };

  it('rebuilds the daemon as well as the app for --built', () => {
    bootUpToSeed('--built');
    assert.equal(readFileSync(daemonDist, 'utf8'), 'rebuilt');
    assert.equal(readFileSync(appOut, 'utf8'), 'rebuilt');
  });

  it('rebuilds the daemon alone for a dev stand', () => {
    bootUpToSeed();
    assert.equal(readFileSync(daemonDist, 'utf8'), 'rebuilt');
    assert.equal(existsSync(appOut), false);
  });
});
