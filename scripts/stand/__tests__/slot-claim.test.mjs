import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';

import { readProcessTable } from '../lib.mjs';
import { claimSlot, handOverClaim, releaseDeadClaims } from '../slot-claim.mjs';

const DEAD = { pid: 2147483646, started: 'Mon Jan  1 00:00:00 2024' };

/** One boot picking a slot: claims the first free one, prints it, then holds it until its stdin closes. */
const BOOTING = `
const { pickSlot, readProcessTable } = await import(process.env.LIB);
const { claimSlot } = await import(process.env.CLAIMS);
const owner = { pid: process.pid, started: readProcessTable().get(process.pid).started, worktree: '/wt' };
process.stdout.write('ready\\n');
await new Promise((go) => process.stdin.once('data', go));
const slot = pickSlot(() => false, (candidate) => claimSlot(candidate, owner).path !== undefined);
process.stdout.write('slot ' + slot + '\\n');
process.stdin.on('end', () => process.exit(0));
`;

describe('slot claims', () => {
  let temp;
  let root;
  const self = () => ({
    pid: process.pid,
    started: readProcessTable().get(process.pid).started,
    worktree: '/wt',
  });

  before(() => {
    temp = mkdtempSync(join(tmpdir(), 'slot-claim-'));
    root = join(temp, 'geniro-stands', 'claims');
  });

  beforeEach(() => {
    rmSync(root, { recursive: true, force: true });
    mkdirSync(root, { recursive: true });
  });

  after(() => rmSync(temp, { recursive: true, force: true }));

  it('gives boots picking at the same moment a slot each, taking over one a dead boot left', async () => {
    writeFileSync(join(root, 'slot-0.1'), JSON.stringify(DEAD));
    const boots = Array.from({ length: 5 }, () => {
      const child = spawn(
        process.execPath,
        ['--input-type=module', '-e', BOOTING],
        {
          env: {
            ...process.env,
            TMPDIR: temp,
            LIB: new URL('../lib.mjs', import.meta.url).href,
            CLAIMS: new URL('../slot-claim.mjs', import.meta.url).href,
          },
          stdio: ['pipe', 'pipe', 'inherit'],
        },
      );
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

  it('keeps a slot for the stand its boot handed it to, until that stand is gone', async () => {
    const app = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
    });
    try {
      const stand = {
        pid: app.pid,
        started: readProcessTable().get(app.pid).started,
        worktree: '/wt',
      };
      const { path } = claimSlot(0, self(), { root });
      handOverClaim(path, stand);
      assert.deepEqual(claimSlot(0, DEAD, { root }), { holder: stand });
    } finally {
      const gone = new Promise((done) => app.once('exit', done));
      app.kill('SIGKILL');
      await gone;
    }
    assert.ok(claimSlot(0, self(), { root }).path);
  });

  it('removes what a stopped stand of one worktree left, and nothing else', () => {
    writeFileSync(
      join(root, 'slot-0.1'),
      JSON.stringify({ ...DEAD, worktree: '/wt' }),
    );
    writeFileSync(
      join(root, 'slot-1.1'),
      JSON.stringify({ ...DEAD, worktree: '/other' }),
    );
    claimSlot(2, self(), { root });
    releaseDeadClaims('/wt', { root });
    assert.deepEqual(readdirSync(root).sort(), ['slot-1.1', 'slot-2.1']);
  });
});
