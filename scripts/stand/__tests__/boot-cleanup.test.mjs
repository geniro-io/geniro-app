import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { stopWhatWeStarted } from '../boot.mjs';
import { listenerPids, readProcessTable } from '../lib.mjs';
import { waitUntil } from './wait-until.mjs';

const APP = `
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [daemon, port, pidFile] = process.argv.slice(2);
process.on('SIGTERM', () => {
  const child = spawn(process.execPath, [daemon, port], { detached: true, stdio: 'ignore' });
  child.unref();
  writeFileSync(pidFile, String(child.pid));
  setTimeout(() => process.exit(0), 200);
});
setInterval(() => {}, 1000);
writeFileSync(pidFile + '.ready', '');
`;

const DAEMON = `
import { createServer } from 'node:net';
setTimeout(() => createServer().listen(Number(process.argv[2]), '127.0.0.1'), 1500);
setTimeout(() => process.exit(0), 120000);
`;

const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

/**
 * A boot that fails stops the app it started; an app that starts its daemon
 * while it is being stopped leaves that daemon behind, orphaned, and it binds
 * the slot's port only later. One pass over the app's tree cannot see it.
 */
describe("a failed boot's cleanup", () => {
  let temp;
  let worktree;
  let daemonPid;

  before(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'boot-cleanup-')));
    worktree = join(temp, 'wt');
    mkdirSync(join(temp, 'profile'), { recursive: true });
    mkdirSync(worktree);
    writeFileSync(join(worktree, 'app.mjs'), APP);
    writeFileSync(join(worktree, 'daemon.mjs'), DAEMON);
  });

  after(() => {
    if (daemonPid) {
      try {
        process.kill(daemonPid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
    rmSync(temp, { recursive: true, force: true });
  });

  it('also stops the daemon its app spawned while being stopped, once it shows on the slot port', async () => {
    const port = await freePort();
    const pidFile = join(temp, 'daemon.pid');
    const since = new Date(Date.now() - 1000).toISOString();
    const app = spawn(
      process.execPath,
      [
        join(worktree, 'app.mjs'),
        join(worktree, 'daemon.mjs'),
        String(port),
        pidFile,
      ],
      { cwd: worktree, detached: true, stdio: 'ignore' },
    );
    app.unref();
    await waitUntil("the app's SIGTERM handler", app.pid, () =>
      existsSync(`${pidFile}.ready`),
    );
    await stopWhatWeStarted({
      parent: app,
      ports: { daemon: port, cdp: 1 },
      profile: join(temp, 'profile'),
      worktree,
      since,
    });
    assert.ok(existsSync(pidFile), 'the app never started its daemon');
    daemonPid = Number(readFileSync(pidFile, 'utf8'));
    assert.equal(readProcessTable().has(daemonPid), false);
    assert.deepEqual(listenerPids(port), []);
  });
});
