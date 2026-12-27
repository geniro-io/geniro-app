import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';

import { STAND_LAUNCH_ENV } from '../launch.mjs';
import { readProcessTable } from '../lib.mjs';
import {
  claimOwner,
  claimSlot,
  foreignHolder,
  handOverClaims,
  releaseClaims,
  releaseSlot,
} from '../slot-claim.mjs';
import { waitUntil } from './wait-until.mjs';

const DEAD = {
  pid: 2147483646,
  started: 'Mon Jan  1 00:00:00 2024',
  worktree: '/wt',
};

/** One boot picking a slot: claims the first free one, prints it, then holds it until its stdin closes. */
const BOOTING = `
const { pickSlot } = await import(process.env.LIB);
const { claimOwner, claimSlot } = await import(process.env.CLAIMS);
const owner = claimOwner(process.pid, '/wt');
process.stdout.write('ready\\n');
await new Promise((go) => process.stdin.once('data', go));
const slot = pickSlot(() => false, (candidate) => claimSlot(candidate, owner) === null);
process.stdout.write('slot ' + slot + '\\n');
process.stdin.on('end', () => process.exit(0));
`;

/** A boot that finds slot 0's old holder gone, says it is about to take the slot, then writes who it found there. */
const RIVAL = `
const { writeFileSync } = await import('node:fs');
const { claimOwner, claimSlot, releaseClaims } = await import(process.env.CLAIMS);
const owner = claimOwner(process.pid, '/rival');
writeFileSync(process.env.TRYING, '');
releaseClaims(JSON.parse(process.env.DEAD));
writeFileSync(process.env.FOUND, JSON.stringify(claimSlot(0, owner)));
`;

describe('slot claims', () => {
  let temp;
  let path;
  const children = [];
  const self = () => claimOwner(process.pid, '/wt');

  const script = (source, env, stdio) => {
    const child = spawn(
      process.execPath,
      ['--input-type=module', '-e', source],
      {
        env: {
          ...process.env,
          TMPDIR: temp,
          LIB: new URL('../lib.mjs', import.meta.url).href,
          CLAIMS: new URL('../slot-claim.mjs', import.meta.url).href,
          ...env,
        },
        stdio,
      },
    );
    children.push(child);
    return child;
  };

  const idle = (args = [], env = {}) => {
    const child = spawn(process.execPath, args, {
      env: { ...process.env, ...env },
      stdio: 'ignore',
    });
    children.push(child);
    return child;
  };

  before(() => {
    temp = mkdtempSync(join(tmpdir(), 'slot-claim-'));
    path = join(temp, 'geniro-stands', 'claims.db');
  });

  beforeEach(() =>
    rmSync(join(temp, 'geniro-stands'), { recursive: true, force: true }),
  );

  after(() => {
    children.forEach((child) => child.kill('SIGKILL'));
    rmSync(temp, { recursive: true, force: true });
  });

  it('gives boots picking at the same moment a slot each, taking over one a dead boot left', async () => {
    claimSlot(0, DEAD, { path });
    const boots = Array.from({ length: 5 }, () => {
      const child = script(BOOTING, {}, ['pipe', 'pipe', 'inherit']);
      let out = '';
      const waiting = [];
      child.stdout.on('data', (chunk) => {
        out += chunk;
        waiting.splice(0).forEach((wake) => wake());
      });
      const line = async (pattern) => {
        while (!pattern.test(out)) {
          await new Promise((wake) => waiting.push(wake));
        }
        return pattern.exec(out)[1];
      };
      return { child, line };
    });
    try {
      await Promise.all(boots.map((boot) => boot.line(/(ready)\n/)));
      boots.forEach((boot) => boot.child.stdin.write('go'));
      const slots = await Promise.all(
        boots.map((boot) => boot.line(/slot (\w+)\n/)),
      );
      assert.deepEqual(slots.sort(), ['0', '1', '2', '3', '4']);
    } finally {
      boots.forEach((boot) => boot.child.stdin.end());
    }
  });

  it('lets nobody release and retake a slot between reading its dead holder and taking it', async () => {
    claimSlot(0, DEAD, { path });
    const found = join(temp, 'found');
    const trying = join(temp, 'trying');
    let rival;
    const holder = claimSlot(0, self(), {
      path,
      readTable: () => {
        rival = script(
          RIVAL,
          { TRYING: trying, FOUND: found, DEAD: JSON.stringify(DEAD) },
          ['ignore', 'ignore', 'inherit'],
        );
        const wait = new Int32Array(new SharedArrayBuffer(4));
        for (let turn = 0; turn < 200 && !existsSync(trying); turn += 1) {
          Atomics.wait(wait, 0, 0, 50);
        }
        assert.ok(existsSync(trying), 'the rival never tried');
        Atomics.wait(wait, 0, 0, 500);
        assert.equal(existsSync(found), false);
        return readProcessTable();
      },
    });
    assert.equal(holder, null);
    const [code] = await once(rival, 'exit');
    assert.equal(code, 0);
    assert.deepEqual(claimSlot(0, DEAD, { path }), self());
  });

  it('keeps every claim for the stand its boot handed them to, until that stand is gone', async () => {
    const app = idle(['-e', 'setInterval(() => {}, 1000)']);
    const stand = claimOwner(app.pid, '/wt');
    claimSlot(0, self(), { path });
    claimSlot(1, self(), { path });
    handOverClaims(self(), stand, { path });
    releaseClaims(self(), { path });
    assert.deepEqual(claimSlot(0, DEAD, { path }), stand);
    assert.deepEqual(claimSlot(1, DEAD, { path }), stand);
    const gone = once(app, 'exit');
    app.kill('SIGKILL');
    await gone;
    assert.equal(claimSlot(0, self(), { path }), null);
  });

  it('releases only what its owner holds', () => {
    const rival = { ...DEAD, pid: DEAD.pid - 1 };
    const table = new Map([DEAD, rival].map((proc) => [proc.pid, proc]));
    const options = { path, readTable: () => table };
    claimSlot(0, DEAD, options);
    claimSlot(1, DEAD, options);
    claimSlot(2, rival, options);
    releaseSlot(0, rival, { path });
    assert.deepEqual(claimSlot(0, rival, options), DEAD);
    releaseSlot(0, DEAD, { path });
    assert.equal(claimSlot(0, rival, options), null);
    releaseClaims(DEAD, { path });
    assert.equal(claimSlot(1, rival, options), null);
    assert.deepEqual(claimSlot(2, DEAD, options), rival);
  });

  it('is never made without a start time, which would leave the slot taken for good', () => {
    assert.throws(
      () => claimOwner(DEAD.pid, '/wt', new Map()),
      /cannot read when process/,
    );
    assert.throws(() =>
      claimSlot(0, { pid: DEAD.pid, worktree: '/wt' }, { path }),
    );
    assert.equal(claimSlot(0, self(), { path }), null);
  });

  it("takes a port held by another process of the same worktree for a stranger's, unless this launch started it", async () => {
    const id = 'stand-10000000000000cc';
    const listening = async (name, env) => {
      const file = join(temp, name);
      const child = idle(
        [
          '-e',
          `const s = require('node:net').createServer().listen(0, '127.0.0.1', () => require('node:fs').writeFileSync(process.argv[1], String(s.address().port)))`,
          file,
        ],
        env,
      );
      const port = await waitUntil(
        `${name} to listen`,
        child.pid,
        () => existsSync(file) && Number(readFileSync(file, 'utf8')),
      );
      return { child, port };
    };
    const stranger = await listening('stranger', {});
    const own = await listening('own', { [STAND_LAUNCH_ENV]: id });
    const parentPid = DEAD.pid;
    assert.match(
      foreignHolder({
        ports: { daemon: stranger.port, cdp: own.port },
        parentPid,
        launchId: id,
      }),
      new RegExp(`held by pid ${stranger.child.pid} .*did not start`),
    );
    assert.equal(
      foreignHolder({
        ports: { daemon: own.port, cdp: own.port },
        parentPid,
        launchId: id,
      }),
      null,
    );
  });
});
