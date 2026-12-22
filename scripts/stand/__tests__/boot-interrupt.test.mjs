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

const BOOT = fileURLToPath(new URL('../boot.mjs', import.meta.url));

const APP = `
require('node:fs').writeFileSync(process.env.APP_PID, String(process.pid));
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

/**
 * `lsof` whose every port listener is the fake app, so no real port is taken:
 * the test holds on a Mac whose stands fill all ten slots.
 */
const LSOF = `#!/bin/sh
case "$*" in
  *-iTCP:*)
    pid=$(cat "$APP_PID" 2>/dev/null)
    [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && echo "$pid" && exit 0
    ;;
esac
exit 1
`;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** A linked git worktree holding just what boot.mjs checks, with an "app" that only stays up. */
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
  let appPidFile;
  const boots = [];
  const appPids = new Set();

  before(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'boot-interrupt-')));
    worktree = fakeWorktree(temp);
    appPidFile = join(temp, 'app.pid');
    mkdirSync(join(temp, 'bin'));
    writeFileSync(join(temp, 'bin', 'ps'), PS, { mode: 0o755 });
    writeFileSync(join(temp, 'bin', 'lsof'), LSOF, { mode: 0o755 });
  });

  after(() => {
    for (const boot of boots) boot.kill('SIGKILL');
    for (const pid of appPids) {
      if (alive(pid)) process.kill(pid, 'SIGKILL');
    }
    rmSync(temp, { recursive: true, force: true });
  });

  for (const [signal, name, psDies] of [
    ['SIGINT', "a Ctrl+C that also reaches the cleanup's ps", true],
    ['SIGTERM', 'SIGTERM', false],
  ]) {
    it(`stops the app it started and records the launch as failed on ${name}`, async () => {
      const psFlag = join(temp, 'ps-dies');
      rmSync(appPidFile, { force: true });
      rmSync(psFlag, { force: true });
      const boot = spawn(
        process.execPath,
        [BOOT, worktree, '--slot', '9', '--no-build'],
        {
          env: {
            ...process.env,
            TMPDIR: temp,
            PATH: `${join(temp, 'bin')}:${process.env.PATH}`,
            APP_PID: appPidFile,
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
        'the app',
        () => existsSync(appPidFile) && readFileSync(appPidFile, 'utf8') !== '',
      );
      const app = Number(readFileSync(appPidFile, 'utf8'));
      appPids.add(app);
      if (psDies) writeFileSync(psFlag, '');
      boot.kill(signal);

      assert.deepEqual(await exited, { code: 1, sig: null });
      assert.equal(alive(app), false);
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
