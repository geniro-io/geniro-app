import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { KILL_CAP, hasArgument, readProcessTable } from '../lib.mjs';

const PHONE = fileURLToPath(new URL('../phone.mjs', import.meta.url));

/** `phone.mjs stop` against real processes: sleepers that wear a phone's command line, under a temp folder of their own. */
describe('phone.mjs stop, end to end', () => {
  let temp;
  let profile;
  let port;
  const sleepers = [];

  before(() => {
    temp = mkdtempSync(join(tmpdir(), 'phone-stop-'));
    mkdirSync(join(temp, 'geniro-stands', 'phones'), { recursive: true });
  });

  after(() => {
    for (const pid of sleepers) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
    rmSync(temp, { recursive: true, force: true });
  });

  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  async function sleeper(args) {
    const child = spawn(
      process.execPath,
      ['-e', 'setTimeout(() => {}, 120000)', '--', ...args],
      { detached: true, stdio: 'ignore' },
    );
    child.unref();
    sleepers.push(child.pid);
    const wanted = args[args.length - 1];
    for (let tries = 0; tries < 100; tries++) {
      const proc = readProcessTable().get(child.pid);
      if (proc?.command.includes(wanted)) {
        return proc;
      }
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error(`pid ${child.pid} never showed its arguments`);
  }

  const phoneArgs = () => [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
  ];

  function record(proc) {
    writeFileSync(
      join(temp, 'geniro-stands', 'phones', `phone-${port}.json`),
      JSON.stringify({
        pid: proc.pid,
        port,
        slot: 0,
        profile,
        started: proc.started,
      }),
    );
  }

  const stop = (pid, ...flags) =>
    spawnSync(process.execPath, [PHONE, 'stop', String(pid), ...flags], {
      env: { ...process.env, TMPDIR: temp },
      encoding: 'utf8',
    });

  it('lists the browser and leaves a process that only names its log alone', async () => {
    port = 9339;
    profile = join(temp, 'geniro-stands', 'phones', 'phone-9339-abc123');
    const browser = await sleeper(phoneArgs());
    const bystander = await sleeper([`${profile}.log`]);
    record(browser);
    const result = stop(browser.pid, '--dry-run');
    assert.equal(result.status, 0, result.stderr);
    const listed = JSON.parse(result.stdout.trim().split('\n').pop());
    assert.deepEqual(listed.stop, [browser.pid]);
    assert.equal(alive(browser.pid) && alive(bystander.pid), true);
  });

  it('signals nothing when the list is over the cap', async () => {
    port = 9349;
    profile = join(temp, 'geniro-stands', 'phones', 'phone-9349-def456');
    const crowd = [];
    for (let at = 0; at <= KILL_CAP; at++) {
      crowd.push(await sleeper(phoneArgs()));
    }
    record(crowd[0]);
    for (const flags of [['--dry-run'], []]) {
      const result = stop(crowd[0].pid, ...flags);
      assert.equal(result.status, 2, result.stdout);
      assert.match(result.stderr, /over the cap/);
    }
    assert.equal(
      crowd.every((proc) => alive(proc.pid)),
      true,
    );
    for (const proc of crowd) {
      process.kill(proc.pid, 'SIGKILL');
    }
  });

  it('never sends Browser.close to whatever else holds the port', async () => {
    const requests = [];
    const server = createServer((request, response) => {
      requests.push(request.url);
      response.end('{}');
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    port = server.address().port;
    profile = join(temp, 'geniro-stands', 'phones', `phone-${port}-0a1b2c`);
    const gone = await sleeper(phoneArgs());
    const leftover = await sleeper(phoneArgs());
    record(gone);
    process.kill(gone.pid, 'SIGKILL');
    for (let tries = 0; tries < 100 && alive(gone.pid); tries++) {
      await new Promise((done) => setTimeout(done, 50));
    }
    const result = await new Promise((done) => {
      const child = spawn(process.execPath, [PHONE, 'stop', String(gone.pid)], {
        env: { ...process.env, TMPDIR: temp },
      });
      let out = '';
      child.stdout.on('data', (chunk) => (out += chunk));
      child.on('close', (status) => done({ status, out }));
    });
    server.close();
    assert.deepEqual(requests, []);
    assert.equal(
      hasArgument(
        readProcessTable().get(leftover.pid)?.command ?? '',
        `--user-data-dir=${profile}`,
      ),
      false,
    );
    assert.match(result.out, /"portBusy":true/);
  });
});
