import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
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
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { listenerPids, slotPorts } from '../lib.mjs';

const BOOT = fileURLToPath(new URL('../boot.mjs', import.meta.url));

const APP = `
const { createServer } = require('node:http');
createServer((_request, response) => response.writeHead(503).end()).listen(Number(process.env.GENIRO_PORT), '127.0.0.1');
setTimeout(() => process.exit(0), 120000);
`;

const ELECTRON = `#!/bin/sh
echo '{}'
`;

/** `ps` that dies of SIGINT once, as the one a repeated Ctrl+C reaches does, after the flag file appears. */
const PS = `#!/bin/sh
if [ -e "$PS_DIES" ]; then rm "$PS_DIES"; kill -INT $$; fi
exec /bin/ps "$@"
`;

const freeSlot = () => {
  for (let slot = 9; slot >= 0; slot--) {
    const { daemon, cdp } = slotPorts(slot);
    if (listenerPids(daemon).length === 0 && listenerPids(cdp).length === 0) {
      return slot;
    }
  }
  throw new Error('every stand port slot is taken');
};

/** A linked git worktree holding just what boot.mjs checks, with an "app" that only listens on the daemon port. */
function fakeWorktree(temp) {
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
  const vite = join(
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
    join(vite, '..'),
    join(electron, '..'),
    join(worktree, 'apps', 'daemon', 'dist'),
    join(worktree, 'apps', 'ui'),
  ]) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(vite, APP);
  writeFileSync(electron, ELECTRON);
  chmodSync(electron, 0o755);
  writeFileSync(join(worktree, 'apps', 'daemon', 'dist', 'main.js'), '');
  return worktree;
}

const until = async (what, probe) => {
  for (let tries = 0; tries < 400; tries++) {
    if (probe()) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error(`never saw ${what}`);
};

describe('a boot that is interrupted', () => {
  let temp;
  let worktree;
  const boots = [];
  const appPids = new Set();

  before(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'boot-interrupt-')));
    worktree = fakeWorktree(temp);
    mkdirSync(join(temp, 'bin'));
    writeFileSync(join(temp, 'bin', 'ps'), PS, { mode: 0o755 });
  });

  after(() => {
    for (const boot of boots) boot.kill('SIGKILL');
    for (const pid of appPids) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
    rmSync(temp, { recursive: true, force: true });
  });

  for (const [signal, name, psDies] of [
    ['SIGINT', "a Ctrl+C that also reaches the cleanup's ps", true],
    ['SIGTERM', 'SIGTERM', false],
  ]) {
    it(`stops the app it started and records the launch as failed on ${name}`, async () => {
      const slot = freeSlot();
      const port = slotPorts(slot).daemon;
      const psFlag = join(temp, 'ps-dies');
      const boot = spawn(
        process.execPath,
        [BOOT, worktree, '--slot', String(slot), '--no-build'],
        {
          env: {
            ...process.env,
            TMPDIR: temp,
            PATH: `${join(temp, 'bin')}:${process.env.PATH}`,
            PS_DIES: psFlag,
          },
          stdio: ['ignore', 'pipe', 'inherit'],
        },
      );
      boots.push(boot);
      let out = '';
      boot.stdout.on('data', (chunk) => (out += chunk));
      const exited = new Promise((done) =>
        boot.on('exit', (code, sig) => done({ code, sig })),
      );
      await until(
        `the app on port ${port}`,
        () => listenerPids(port).length > 0,
      );
      for (const pid of listenerPids(port)) appPids.add(pid);
      if (psDies) writeFileSync(psFlag, '');
      boot.kill(signal);

      assert.deepEqual(await exited, { code: 1, sig: null });
      assert.deepEqual(listenerPids(port), []);
      assert.equal(existsSync(psFlag), false);
      const printed = JSON.parse(out.trim().split('\n').at(-1));
      assert.equal(printed.error, `interrupted by ${signal}`);
      const launches = join(temp, 'geniro-stands', 'launches');
      const record = readdirSync(launches)
        .map((file) => JSON.parse(readFileSync(join(launches, file), 'utf8')))
        .find((each) => each.launchId === printed.launchId);
      assert.equal(record.status, 'failed');
    });
  }
});
