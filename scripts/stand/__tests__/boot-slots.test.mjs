import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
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
import { after, before, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  claimOwner,
  claimSlot,
  claimWorktree,
  releaseClaims,
} from '../slot-claim.mjs';
import { fakeWorktree } from './fake-worktree.mjs';
import { waitUntil } from './wait-until.mjs';

const BOOT = fileURLToPath(new URL('../boot.mjs', import.meta.url));

/** `turbo run build` during which another process takes slot 0, when TAKE_DURING_BUILD is set. */
const TURBO = `
const { writeFileSync } = require('node:fs');
if (process.env.TAKE_DURING_BUILD === '1') writeFileSync(process.env.SQUATTED, '');
`;

/** The app: notes its pid and the daemon port it was given and, when told to, stays up with another process on it. */
const APP = `
const { writeFileSync } = require('node:fs');
writeFileSync(process.env.APP_PORT, process.env.GENIRO_PORT);
writeFileSync(process.env.APP_PID, String(process.pid));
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

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('a slot that another process takes', () => {
  let temp;
  let worktree;
  let squatter;
  let appPort;
  let appPid;

  const claims = () => ({ path: join(temp, 'geniro-stands', 'claims.db') });
  /** Whether a boot of `worktree` could take slots 0 and 1 and the worktree itself. */
  const assertAllFree = () => {
    const next = claimOwner(process.pid, worktree);
    assert.deepEqual(
      [
        claimWorktree(worktree, next, claims()),
        claimSlot(0, next, claims()),
        claimSlot(1, next, claims()),
      ],
      [null, null, null],
    );
    releaseClaims(next, claims());
  };

  before(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'boot-slots-')));
    worktree = fakeWorktree(temp, APP);
    appPort = join(temp, 'app-port');
    appPid = join(temp, 'app-pid');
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
    rmSync(appPid, { force: true });
    rmSync(claims().path, { force: true });
  });

  after(() => {
    squatter.kill('SIGKILL');
    rmSync(temp, { recursive: true, force: true });
  });

  const start = (options, env = {}) => [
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
        APP_PID: appPid,
        ...env,
      },
      encoding: 'utf8',
    },
  ];
  const lastLine = (stdout) => JSON.parse(stdout.trim().split('\n').at(-1));

  const boot = (options, env) => {
    const { stdout, stderr } = spawnSync(...start(options, env));
    return { ...lastLine(stdout), stderr };
  };

  const port = () =>
    existsSync(appPort) ? readFileSync(appPort, 'utf8') : null;

  it('moves to the next free slot when the port is taken during the build', () => {
    const printed = boot([], { TAKE_DURING_BUILD: '1' });
    assert.equal(port(), '47635');
    assert.match(printed.stderr, /slot 0 was taken while the stand was built/);
    assertAllFree();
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
    assertAllFree();
  });

  it('gives up, not waits, when another process takes the port after the app started', () => {
    const printed = boot(['--no-build'], { TAKE_AFTER_SPAWN: '1' });
    assert.match(
      printed.error,
      new RegExp(
        `port 47625 is held by pid ${squatter.pid} .*which this stand did not start`,
      ),
    );
    assertAllFree();
  });

  it('refuses a second boot of a worktree while the first still cleans up after its app died', async () => {
    const first = spawn(...start(['--no-build']));
    let stdout = '';
    first.stdout.on('data', (chunk) => (stdout += chunk));
    const exited = once(first, 'close');
    const app = Number(
      await waitUntil(
        'the app',
        first.pid,
        () => existsSync(appPid) && readFileSync(appPid, 'utf8'),
      ),
    );
    await waitUntil('the app to die', first.pid, () => !isAlive(app));
    rmSync(appPort, { force: true });

    const second = boot(['--no-build']);

    assert.equal(first.exitCode, null, 'the first boot ended too early');
    assert.match(
      second.error,
      new RegExp(`another boot of this worktree \\(pid ${first.pid}\\)`),
    );
    assert.equal(port(), null);
    await exited;
    assert.match(lastLine(stdout).error, /the stand exited while waiting/);
    assertAllFree();
  });

  it('leaves a slot another boot has claimed to that boot', () => {
    const holder = claimOwner(squatter.pid, '/another/worktree');
    claimSlot(0, holder, claims());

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
    assert.deepEqual(
      claimSlot(0, claimOwner(process.pid, worktree), claims()),
      holder,
    );
  });
});
