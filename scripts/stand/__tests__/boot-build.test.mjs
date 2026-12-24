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

/**
 * `turbo run build` that writes the output of each filtered workspace, as the real builds do; with
 * DAEMON_BUILD_FAILS it writes all but the daemon's and exits 1.
 */
const TURBO = `
const { mkdirSync, writeFileSync } = require('node:fs');
const { dirname } = require('node:path');
const outputs = {
  '--filter=@geniro/daemon': 'apps/daemon/dist/main.js',
  '--filter=@geniro/ui': 'apps/ui/out/main/index.js',
};
const daemonFails = process.env.DAEMON_BUILD_FAILS === '1';
for (const arg of process.argv) {
  if (outputs[arg] && !(daemonFails && arg === '--filter=@geniro/daemon')) {
    mkdirSync(dirname(outputs[arg]), { recursive: true });
    writeFileSync(outputs[arg], 'rebuilt');
  }
}
if (daemonFails) {
  console.error('@geniro/daemon#build: command exited (1)');
  process.exit(1);
}
`;

/** The app, which leaves a mark when a boot starts it. */
const APP = `require('node:fs').writeFileSync(process.env.APP_STARTED, '');`;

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
    worktree = fakeWorktree(temp, APP);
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

  const boot = (options, env) => {
    writeFileSync(daemonDist, 'stale');
    rmSync(join(worktree, 'apps', 'ui', 'out'), {
      recursive: true,
      force: true,
    });
    const { status, stdout } = spawnSync(
      process.execPath,
      [BOOT, worktree, ...options],
      {
        env: {
          ...process.env,
          TMPDIR: temp,
          PATH: `${join(temp, 'bin')}:${process.env.PATH}`,
          ...env,
        },
        encoding: 'utf8',
      },
    );
    return { status, printed: JSON.parse(stdout.trim().split('\n').at(-1)) };
  };
  const bootUpToSeed = (...options) =>
    assert.equal(
      boot(['--seed', 'fixtures', ...options]).printed.error,
      'the seed failed',
    );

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

  it('starts nothing and names the build log when the daemon build fails', () => {
    const appStarted = join(temp, 'app-started');
    const { status, printed } = boot(['--built', '--timeout', '1'], {
      DAEMON_BUILD_FAILS: '1',
      APP_STARTED: appStarted,
    });
    assert.deepEqual(
      {
        status,
        error: printed.error,
        appStarted: existsSync(appStarted),
        launchRecorded: existsSync(join(temp, 'geniro-stands', 'launches')),
      },
      {
        status: 1,
        error: 'the daemon and app build failed',
        appStarted: false,
        launchRecorded: false,
      },
    );
    assert.match(printed.log, /build\.log$/);
    assert.match(
      printed.logTail,
      /@geniro\/daemon#build: command exited \(1\)/,
    );
  });
});
