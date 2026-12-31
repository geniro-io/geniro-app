import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { readProcessTable, standHomeDir, worktreeKey } from '../lib.mjs';
import { claimOwner, claimWorktree } from '../slot-claim.mjs';
import { waitUntil } from './wait-until.mjs';

const STOP = fileURLToPath(new URL('../stop.mjs', import.meta.url));

const SLEEP = 'setTimeout(() => {}, 120000)';

/** Ends what it becomes after two minutes: a run cut short never gets to `after`, and an orphan would stay for good. */
const MORTAL = 'alarm 120; exec { $ARGV[0] } @ARGV';

const RESTARTING_APP = `
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [pidFile] = process.argv.slice(2);
process.on('SIGTERM', () => {
  const daemon = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], {
    detached: true,
    stdio: 'ignore',
  });
  daemon.unref();
  writeFileSync(pidFile, String(daemon.pid));
  setTimeout(() => process.exit(0), 100);
});
writeFileSync(pidFile + '.ready', '');
setTimeout(() => process.exit(0), 120000);
`;

describe("stop.mjs takes only the stand's own processes", () => {
  let temp;
  let worktree;
  let profile;
  const started = new Set();

  const git = (cwd, args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args],
      { cwd, stdio: 'ignore' },
    );

  before(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'stop-own-')));
    const repo = join(temp, 'repo');
    git(temp, ['init', '-q', repo]);
    git(repo, ['commit', '--allow-empty', '-q', '-m', 'init']);
    worktree = join(temp, 'wt');
    git(repo, ['worktree', 'add', '-q', worktree]);
    profile = join(
      temp,
      'geniro-stands',
      `${worktreeKey(worktree)}-slot0`,
    );
    mkdirSync(profile, { recursive: true });
    writeFileSync(join(profile, 'geniro.db'), '');
    writeFileSync(join(temp, 'app.mjs'), RESTARTING_APP);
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

  const standEnv = () => ({ ...process.env, HOME: standHomeDir(profile) });

  async function orphan(command, args, env = process.env) {
    const pidFile = join(temp, 'pid');
    writeFileSync(pidFile, '');
    const shell = spawn(
      '/bin/sh',
      [
        '-c',
        'pid="$1"; shift; "$@" > /dev/null 2>&1 & echo $! > "$pid"',
        'sh',
        pidFile,
        '/usr/bin/perl',
        '-e',
        MORTAL,
        command,
        ...args,
      ],
      { cwd: worktree, detached: true, stdio: 'ignore', env },
    );
    await new Promise((done) => shell.on('exit', done));
    const pid = Number(readFileSync(pidFile, 'utf8').trim());
    started.add(pid);
    await waitUntil('the orphan command line', pid, () => {
      const line = readProcessTable().get(pid)?.command;
      return line?.includes(args.at(-1)) && !line.includes(MORTAL);
    });
    return pid;
  }

  const stop = (...flags) => {
    const result = spawnSync(process.execPath, [STOP, worktree, ...flags], {
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: temp },
    });
    const last = result.stdout.trim().split('\n').pop();
    return { ...result, json: last?.startsWith('{') ? JSON.parse(last) : null };
  };

  it('stops what carries the stand and leaves another process of the same folder running', async () => {
    const underStandHome = await orphan(
      process.execPath,
      ['-e', SLEEP],
      standEnv(),
    );
    const liveLog = await orphan('/bin/sh', [
      '-c',
      'while :; do sleep 1; done',
      join(profile, 'geniro.db'),
    ]);
    const stranger = await orphan(process.execPath, ['-e', SLEEP]);
    const watcher = spawn(
      process.execPath,
      ['-e', SLEEP, join(profile, 'stand.log')],
      { cwd: worktree, stdio: 'ignore' },
    );
    started.add(watcher.pid);
    await waitUntil('the watcher command line', watcher.pid, () =>
      readProcessTable().get(watcher.pid)?.command.includes('stand.log'),
    );

    const result = stop();

    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(alive(underStandHome), false);
    assert.equal(alive(liveLog), false);
    assert.equal(alive(stranger), true, result.stdout);
    assert.equal(alive(watcher.pid), true, result.stdout);
    assert.ok(result.json.leftAlone.includes(stranger));
    assert.ok(!result.json.stopped.includes(stranger));
  });

  it("leaves another worktree's running stand on one of its profiles, and a tail of a stand log", async () => {
    const other = join(temp, 'wt-other');
    git(join(temp, 'repo'), ['worktree', 'add', '-q', other]);
    const ownSlot1 = join(
      temp,
      'geniro-stands',
      `${worktreeKey(worktree)}-slot1`,
    );
    mkdirSync(ownSlot1, { recursive: true });
    writeFileSync(join(ownSlot1, 'stand.log'), '');
    const login = join(standHomeDir(profile), '.codex', 'auth.json');
    mkdirSync(join(standHomeDir(profile), '.codex'), { recursive: true });
    symlinkSync(join(temp, 'app.mjs'), login);
    const otherApp = await orphan(
      process.execPath,
      ['-e', SLEEP],
      standEnv(),
    );
    const state = join(temp, 'geniro-stands', `${worktreeKey(other)}.json`);
    writeFileSync(
      state,
      JSON.stringify({
        worktree: other,
        profile,
        slot: 0,
        pids: {
          parent: otherApp,
          parentStarted: readProcessTable().get(otherApp).started,
        },
      }),
    );
    const logger = (db) =>
      orphan('/bin/sh', ['-c', 'while :; do sleep 1; done', db]);
    const otherLogger = await logger(join(profile, 'geniro.db'));
    const ownLogger = await logger(join(ownSlot1, 'geniro.db'));
    const tail = await orphan('/usr/bin/tail', [
      '-f',
      join(ownSlot1, 'stand.log'),
    ]);

    try {
      const result = stop();

      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.equal(alive(ownLogger), false, result.stdout);
      assert.equal(alive(otherApp), true, result.stdout);
      assert.equal(alive(otherLogger), true, result.stdout);
      assert.equal(alive(tail), true, result.stdout);
      assert.equal(existsSync(login), true);
    } finally {
      rmSync(state, { force: true });
      rmSync(login, { force: true });
      for (const pid of [otherApp, otherLogger, tail]) {
        if (alive(pid)) {
          process.kill(pid, 'SIGKILL');
        }
      }
    }
  });

  it('signals nothing and says so while a boot holds the worktree and nothing is there to stop', async () => {
    const booting = await orphan(process.execPath, ['-e', SLEEP]);
    const claims = join(temp, 'geniro-stands', 'claims.db');
    claimWorktree(worktree, claimOwner(booting, worktree), { path: claims });

    try {
      for (const flags of [['--dry-run'], []]) {
        const result = stop(...flags);

        assert.notEqual(result.status, 0, result.stdout);
        assert.match(
          result.stderr,
          new RegExp(
            `boot \\(pid ${booting}\\) is still starting; wait for it or interrupt it, then stop again`,
          ),
        );
      }
      assert.equal(alive(booting), true);
    } finally {
      rmSync(claims, { force: true });
    }
  });

  it('also stops the daemon a dying app starts again', async () => {
    const pidFile = join(temp, 'daemon.pid');
    const app = await orphan(
      process.execPath,
      [join(temp, 'app.mjs'), pidFile],
      standEnv(),
    );
    await waitUntil("the app's SIGTERM handler", app, () =>
      existsSync(`${pidFile}.ready`),
    );

    const result = stop();

    assert.equal(result.status, 0, result.stdout + result.stderr);
    const daemon = Number(readFileSync(pidFile, 'utf8'));
    started.add(daemon);
    assert.equal(alive(daemon), false, result.stdout);
    assert.ok(result.json.stopped.includes(daemon));
  });
});
