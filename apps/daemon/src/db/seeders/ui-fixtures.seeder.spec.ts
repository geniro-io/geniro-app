import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { describe, expect, it } from 'vitest';

import { startLiveLog } from './ui-fixtures.seeder';

async function until(check: () => boolean, ms: number): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) {
      throw new Error(`not within ${ms} ms`);
    }
    await sleep(50);
  }
}

describe('startLiveLog', () => {
  it('stops once the profile it was seeded into is deleted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'geniro-live-log-'));
    const db = join(dir, 'geniro.db');
    const log = join(dir, 'watch-build.log');
    writeFileSync(db, '');
    writeFileSync(log, '');
    const child = startLiveLog(log, db);
    const exited = new Promise<{ code: number | null }>((resolve) => {
      child.once('exit', (code) => resolve({ code }));
    });
    const wait = new AbortController();
    try {
      await until(
        () => readFileSync(log, 'utf8').includes('rebuilt in 88ms'),
        5_000,
      );
      rmSync(dir, { recursive: true, force: true });

      expect(
        await Promise.race([
          exited,
          sleep(5_000, 'still running', { signal: wait.signal }),
        ]),
      ).toEqual({ code: 0 });
    } finally {
      wait.abort();
      if (
        child.pid !== undefined &&
        child.exitCode === null &&
        child.signalCode === null
      ) {
        process.kill(-child.pid, 'SIGKILL');
      }
      rmSync(dir, { recursive: true, force: true });
    }
  }, 15_000);
});
