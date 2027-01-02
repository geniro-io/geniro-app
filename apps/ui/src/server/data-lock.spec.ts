import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { AlreadyRunningError, holdDataDir } from './data-lock';

const letGo: (() => unknown)[] = [];
afterEach(() => {
  for (const release of letGo.splice(0)) {
    release();
  }
});

/** Another Geniro, as far as the folder is concerned: a process that holds its lock until it is killed. */
async function anotherProcessHolding(dataDir: string) {
  const child = spawn(
    process.execPath,
    [
      '-e',
      `const { DatabaseSync } = require('node:sqlite');
       globalThis.lock = new DatabaseSync(process.argv[1]);
       globalThis.lock.exec('BEGIN EXCLUSIVE');
       console.log('held');
       setInterval(() => {}, 1000);`,
      join(dataDir, 'server.lock'),
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  letGo.push(() => child.kill('SIGKILL'));
  await once(child.stdout, 'data');
  return child;
}

describe('holdDataDir', () => {
  it('refuses a folder another Geniro works on, and takes it over once that one was killed', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'server-lock-'));
    const other = await anotherProcessHolding(dataDir);

    expect(() => holdDataDir(dataDir)).toThrow(AlreadyRunningError);

    other.kill('SIGKILL');
    await once(other, 'exit');
    letGo.push(holdDataDir(dataDir));
  });

  it('lets the folder go when this one stops', () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'server-lock-'));

    holdDataDir(dataDir)();

    letGo.push(holdDataDir(dataDir));
  });
});
