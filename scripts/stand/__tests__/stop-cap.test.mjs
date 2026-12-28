import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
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

import {
  KILL_CAP,
  defaultProfile,
  readProcessTable,
  standHomeDir,
} from '../lib.mjs';
import { waitUntil } from './wait-until.mjs';

const STOP = fileURLToPath(new URL('../stop.mjs', import.meta.url));

/** `stop.mjs` against real processes of a stand of a linked worktree of a temp repository. */
describe('stop.mjs, end to end', () => {
  let temp;
  let worktree;
  let pidFile;
  const started = new Set();

  const git = (cwd, args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args],
      { cwd, stdio: 'ignore' },
    );

  before(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'stop-cap-')));
    const repo = join(temp, 'repo');
    git(temp, ['init', '-q', repo]);
    git(repo, ['commit', '--allow-empty', '-q', '-m', 'init']);
    worktree = join(temp, 'wt');
    git(repo, ['worktree', 'add', '-q', worktree]);
    pidFile = join(temp, 'pids');
  });

  after(() => {
    kill([...started]);
    rmSync(temp, { recursive: true, force: true });
  });

  function kill(pids) {
    for (const pid of pids) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone
      }
      started.delete(pid);
    }
  }

  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  /** Sleepers under the stand's HOME, left without a parent as a stand's own servers are. */
  async function sleepers(count) {
    writeFileSync(pidFile, '');
    const shell = spawn(
      '/bin/sh',
      [
        '-c',
        'i=0; while [ "$i" -lt "$1" ]; do "$2" -e "setTimeout(() => {}, 120000)" > /dev/null 2>&1 & echo $! >> "$3"; i=$((i + 1)); done',
        'sh',
        String(count),
        process.execPath,
        pidFile,
      ],
      {
        cwd: worktree,
        detached: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          HOME: standHomeDir(defaultProfile(worktree, 0)),
        },
      },
    );
    await new Promise((done) => shell.on('exit', done));
    const pids = readFileSync(pidFile, 'utf8').trim().split('\n').map(Number);
    pids.forEach((pid) => started.add(pid));
    await waitUntil("the sleepers' command lines", pids[0], () => {
      const table = readProcessTable();
      return pids.every((pid) =>
        table.get(pid)?.command.includes('setTimeout'),
      );
    });
    return pids;
  }

  const stop = (...flags) =>
    spawnSync(process.execPath, [STOP, worktree, ...flags], {
      encoding: 'utf8',
    });

  it("lists the stand's processes and signals none on a dry run", async () => {
    const pids = await sleepers(3);
    try {
      const result = stop('--dry-run');
      assert.equal(result.status, 0, result.stderr);
      const listed = JSON.parse(result.stdout.trim().split('\n').pop());
      assert.ok(pids.every((pid) => listed.stop.includes(pid)));
      assert.ok(pids.every(alive));
    } finally {
      kill(pids);
    }
  });

  it('signals nothing when the list is over the cap, dry run or not', async () => {
    const pids = await sleepers(KILL_CAP + 1);
    try {
      for (const flags of [['--dry-run'], []]) {
        const result = stop(...flags);
        assert.equal(result.status, 2, result.stdout.slice(-300));
        assert.match(result.stderr, /over the cap/);
      }
      assert.ok(pids.every(alive));
    } finally {
      kill(pids);
    }
  });
});
