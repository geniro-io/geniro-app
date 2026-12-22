import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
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

import { readProcessTable } from '../lib.mjs';

const STOP = fileURLToPath(new URL('../stop.mjs', import.meta.url));

/**
 * `stop.mjs --launch` against real processes in a linked worktree of a temp
 * repository: a launch is two sleepers there, the later one a new launch of
 * the same worktree and slot, so the folder alone cannot tell them apart.
 */
describe('stop.mjs scoped to a launch, end to end', () => {
  let temp;
  let worktree;
  let launches;
  const started = new Set();

  const git = (cwd, args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args],
      { cwd, stdio: 'ignore' },
    );

  before(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'stop-launch-')));
    const repo = join(temp, 'repo');
    git(temp, ['init', '-q', repo]);
    git(repo, ['commit', '--allow-empty', '-q', '-m', 'init']);
    worktree = join(temp, 'wt');
    git(repo, ['worktree', 'add', '-q', worktree]);
    launches = join(temp, 'geniro-stands', 'launches');
    mkdirSync(launches, { recursive: true });
  });

  after(() => {
    for (const pid of started) {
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

  /** A sleeper with its cwd in the worktree and no parent, as a stand's processes are once its boot has exited. */
  async function sleeper() {
    const pidFile = join(temp, 'pid');
    writeFileSync(pidFile, '');
    const shell = spawn(
      '/bin/sh',
      [
        '-c',
        '"$1" -e "setTimeout(() => {}, 120000)" > /dev/null 2>&1 & echo $! > "$2"',
        'sh',
        process.execPath,
        pidFile,
      ],
      { cwd: worktree, detached: true, stdio: 'ignore' },
    );
    await new Promise((done) => shell.on('exit', done));
    const pid = Number(readFileSync(pidFile, 'utf8').trim());
    started.add(pid);
    for (let tries = 0; tries < 200; tries++) {
      const proc = readProcessTable().get(pid);
      if (proc?.command.includes('setTimeout')) {
        return proc;
      }
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error('the sleeper never showed its command line');
  }

  function record(id, patch) {
    writeFileSync(
      join(launches, `${id}.json`),
      JSON.stringify({
        launchId: id,
        kind: 'stand',
        status: 'up',
        mode: 'dev',
        worktree,
        profile: join(temp, 'profile'),
        slot: 9,
        ports: { daemon: 47715, cdp: 9423 },
        ...patch,
      }),
    );
  }

  const stop = (...flags) => {
    const result = spawnSync(process.execPath, [STOP, worktree, ...flags], {
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: temp },
    });
    const last = result.stdout.trim().split('\n').pop();
    return { ...result, json: last?.startsWith('{') ? JSON.parse(last) : null };
  };

  it("refuses a stopped launch's id and signals nothing, though a new launch runs in its worktree", async () => {
    const current = await sleeper();
    const old = 'stand-2000000000000001';
    record(old, {
      status: 'stopped',
      stoppedAt: '2026-12-21T18:00:00.000Z',
      owner: { pid: 1, started: 'Mon Dec 21 10:00:00 2026', browserId: 'x' },
    });
    for (const flags of [['--dry-run'], []]) {
      const result = stop('--launch', old, ...flags);
      assert.equal(result.status, 2, result.stdout.slice(-400));
      assert.match(result.stderr, /was stopped at .*nothing was signalled/);
      assert.doesNotMatch(result.stdout, new RegExp(`\\b${current.pid}\\b`));
    }
    assert.ok(alive(current.pid));
  });

  it('refuses a failed or unfinished launch', async () => {
    const current = await sleeper();
    record('stand-2000000000000002', { status: 'failed', error: 'timed out' });
    record('stand-2000000000000003', { status: 'starting' });
    for (const id of ['stand-2000000000000002', 'stand-2000000000000003']) {
      const result = stop('--launch', id);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /nothing was signalled/);
    }
    assert.ok(alive(current.pid));
  });

  it('refuses a launch still marked up whose recorded process is gone or its pid reused', async () => {
    const current = await sleeper();
    record('stand-2000000000000004', {
      owner: {
        pid: current.pid,
        started: 'Mon Jan  1 00:00:00 2024',
        browserId: 'x',
      },
      parent: { pid: 999999, started: current.started },
    });
    const result = stop('--launch', 'stand-2000000000000004');
    assert.equal(result.status, 2, result.stdout.slice(-400));
    assert.match(result.stderr, /none of its recorded processes left/);
    assert.ok(alive(current.pid));
  });

  it('stops only the processes the launch recorded, and marks it stopped', async () => {
    const mine = await sleeper();
    const other = await sleeper();
    const id = 'stand-2000000000000005';
    // No slot: with one, a port another stand holds fails the stop.
    record(id, {
      slot: undefined,
      owner: { pid: mine.pid, started: mine.started, browserId: 'x' },
    });
    const dry = stop('--launch', id, '--dry-run');
    assert.equal(dry.status, 0, dry.stderr);
    assert.deepEqual(dry.json.stop, [mine.pid]);
    const result = stop('--launch', id);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.json.stopped, [mine.pid]);
    assert.equal(alive(mine.pid), false);
    assert.ok(alive(other.pid));
    const saved = JSON.parse(
      readFileSync(join(launches, `${id}.json`), 'utf8'),
    );
    assert.equal(saved.status, 'stopped');
  });
});
