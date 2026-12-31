import type * as fs from 'node:fs';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ isBusy: false }));
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof fs>();
  return {
    ...real,
    readFileSync: (...args: Parameters<typeof real.readFileSync>) => {
      if (disk.isBusy) {
        throw Object.assign(new Error('too many open files'), {
          code: 'EMFILE',
        });
      }
      return real.readFileSync(...args);
    },
  };
});

import { AccessKeys } from './access-keys';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'geniro-keys-'));
});
afterEach(() => {
  disk.isBusy = false;
  rmSync(dir, { recursive: true, force: true });
});

it('changes nothing, and says so, while its file cannot be opened', () => {
  const path = join(dir, 'access-keys.json');
  const keys = new AccessKeys(path);
  const { secret, key } = keys.create('CI', 'run');
  const kept = readFileSync(path, 'utf8');

  disk.isBusy = true;
  expect(() => keys.revoke(key.id)).toThrow('Nothing was changed');
  expect(() => keys.create('Other', 'read')).toThrow('Nothing was changed');
  expect(keys.use(secret)).toBeNull();

  disk.isBusy = false;
  expect(readFileSync(path, 'utf8')).toBe(kept);
  expect(keys.revoke(key.id)).toBe(true);
  expect(keys.use(secret)).toBeNull();
});
