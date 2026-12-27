import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { readProcessTable, worktreeKey } from '../lib.mjs';
import { fakeWorktree } from './fake-worktree.mjs';

const BOOT = fileURLToPath(new URL('../boot.mjs', import.meta.url));

/** `turbo run build` during which another process takes slot 0, when TAKE_DURING_BUILD is set. */
const TURBO = `
const { writeFileSync } = require('node:fs');
if (process.env.TAKE_DURING_BUILD === '1') writeFileSync(process.env.SQUATTED, '');
`;

/** The app: notes the daemon port it was given and, when told to, stays up with another process on it. */
const APP = `
const { writeFileSync } = require('node:fs');
writeFileSync(process.env.APP_PORT, process.env.GENIRO_PORT);
if (process.env.TAKE_AFTER_SPAWN === '1') {
  writeFileSync(process.env.SQUATTED, '');
  setInterval(() => {}, 1000);
}
`;

/** `lsof` where the squatter process listens on slot 0's daemon port once its flag exists. */
const LSOF = `#!/bin/sh
case "$*" in
  *-iTCP:47625*) [ -e "$SQUATTED" ] && cat "$SQUATTER_PID" && exit 0 ;;
esac
exit 1
`;

describe('a slot that another process takes', () => {
  let temp;
  let worktree;
  let squatter;
  let appPort;

  const claims = () => join(temp, 'geniro-stands', 'claims');
  const claimNames = () => (existsSync(claims()) ? readdirSync(claims()) : []);

  before(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'boot-slots-')));
    worktree = fakeWorktree(temp, APP);
    appPort = join(temp, 'app-port');
    const turbo = join(worktree, 'node_modules', 'turbo', 'bin');
    mkdirSync(turbo, { recursive: true });
    writeFileSync(join(turbo, 'turbo'), TURBO);
    mkdirSync(join(temp, 'bin'));
    writeFileSync(join(temp, 'bin', 'lsof'), LSOF, { mode: 0o755 });
    squatter = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
    });
    writeFileSync(join(temp, 'squatter.pid'), String(squatter.pid));
  });

  beforeEach(() => {
    rmSync(join(temp, 'squatted'), { force: true });
    rmSync(appPort, { force: true });
    rmSync(claims(), { recursive: true, force: true });
  });

  after(() => {
    squatter.kill('SIGKILL');
    rmSync(temp, { recursive: true, force: true });
  });

  const boot = (options, env = {}) => {
    const { stdout, stderr } = spawnSync(
      process.execPath,
      [BOOT, worktree, '--timeout', '30', ...options],
      {
        env: {
          ...process.env,
          TMPDIR: temp,
          PATH: `${join(temp, 'bin')}:${process.env.PATH}`,
          SQUATTED: join(temp, 'squatted'),
          SQUATTER_PID: join(temp, 'squatter.pid'),
          APP_PORT: appPort,
          ...env,
        },
        encoding: 'utf8',
      },
    );
    return { ...JSON.parse(stdout.trim().split('\n').at(-1)), stderr };
  };

  const port = () =>
    existsSync(appPort) ? readFileSync(appPort, 'utf8') : null;

  it('moves to the next free slot when the port is taken during the build', () => {
    const printed = boot([], { TAKE_DURING_BUILD: '1' });
    assert.equal(port(), '47635');
    assert.match(printed.stderr, /slot 0 was taken while the stand was built/);
    assert.deepEqual(claimNames(), []);
  });

  it('fails at once, naming the holder, when --slot names the taken port', () => {
    const printed = boot(['--slot', '0'], { TAKE_DURING_BUILD: '1' });
    assert.match(
      printed.error,
      new RegExp(
        `slot 0 was taken while the stand was built: port 47625 is held by pid ${squatter.pid} `,
      ),
    );
    assert.equal(port(), null);
    assert.deepEqual(claimNames(), []);
  });

  it('gives up, not waits, when another process takes the port after the app started', () => {
    const printed = boot(['--no-build'], { TAKE_AFTER_SPAWN: '1' });
    assert.match(
      printed.error,
      new RegExp(
        `port 47625 is held by pid ${squatter.pid} .*which this stand did not start`,
      ),
    );
    assert.deepEqual(claimNames(), []);
  });

  it('refuses a second boot of a worktree whose first is still starting', () => {
    mkdirSync(claims(), { recursive: true });
    const first = {
      pid: squatter.pid,
      started: readProcessTable().get(squatter.pid).started,
      worktree,
    };
    writeFileSync(
      join(claims(), `tree-${worktreeKey(worktree)}.1`),
      JSON.stringify(first),
    );
    const printed = boot(['--no-build']);
    assert.match(
      printed.error,
      new RegExp(`another boot of this worktree \\(pid ${squatter.pid}\\)`),
    );
    assert.equal(port(), null);
  });

  it('leaves a slot another boot has claimed to that boot', () => {
    mkdirSync(claims(), { recursive: true });
    const holder = {
      pid: squatter.pid,
      started: readProcessTable().get(squatter.pid).started,
      worktree: '/another/worktree',
    };
    writeFileSync(join(claims(), 'slot-0.1'), JSON.stringify(holder));

    boot(['--no-build']);
    assert.equal(port(), '47635');

    rmSync(appPort, { force: true });
    const named = boot(['--no-build', '--slot', '0']);
    assert.match(
      named.error,
      new RegExp(
        `slot 0 is claimed by pid ${squatter.pid}, booting /another/worktree`,
      ),
    );
    assert.equal(port(), null);
    assert.deepEqual(claimNames(), ['slot-0.1']);
  });
});
