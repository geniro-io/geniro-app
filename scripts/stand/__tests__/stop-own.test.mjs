import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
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
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { readProcessTable, standHomeDir, worktreeKey } from '../lib.mjs';
import { waitUntil } from './wait-until.mjs';

const STOP = fileURLToPath(new URL('../stop.mjs', import.meta.url));

const SLEEP = 'setTimeout(() => {}, 120000)';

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
        command,
        ...args,
      ],
      { cwd: worktree, detached: true, stdio: 'ignore', env },
    );
    await new Promise((done) => shell.on('exit', done));
    const pid = Number(readFileSync(pidFile, 'utf8').trim());
    started.add(pid);
    await waitUntil('the orphan command line', pid, () =>
      readProcessTable().get(pid)?.command.includes(args.at(-1)),
    );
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
