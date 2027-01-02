import type * as fs from 'node:fs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

it.each([
  ['cut short', '{"port":47000,"keys":['],
  ['not an object', '[]'],
  ['with no list of keys in it', '{"port":47000,"keys":{}}'],
])(
  'changes nothing, and names the file, while it is %s',
  (_damage, damaged) => {
    const path = join(dir, 'access-keys.json');
    const keys = new AccessKeys(path);
    const { key } = keys.create('CI', 'run');
    writeFileSync(path, damaged);

    const refusal = `damaged. Nothing was changed: ${path}`;
    expect(() => keys.revoke(key.id)).toThrow(refusal);
    expect(() => keys.create('Other', 'read')).toThrow(refusal);
    expect(() => keys.rememberPort(47_001)).toThrow(refusal);
    expect(keys.list()).toEqual([]);
    expect(readFileSync(path, 'utf8')).toBe(damaged);
  },
);

it('keeps what it does not read in the file, until that key is revoked', () => {
  const path = join(dir, 'access-keys.json');
  const keys = new AccessKeys(path);
  const { secret, key } = keys.create('CI', 'run');
  const [mine] = (JSON.parse(readFileSync(path, 'utf8')) as { keys: object[] })
    .keys;
  const newer = { id: 'from-a-newer-geniro', right: 'admin' };
  const extended = { ...mine, scope: 'one-project' };
  writeFileSync(path, JSON.stringify({ port: null, keys: [newer, extended] }));
  const stored = () =>
    (JSON.parse(readFileSync(path, 'utf8')) as { keys: object[] }).keys;

  expect(keys.use(secret)?.id).toBe(key.id);
  keys.rememberPort(47_000);
  const other = keys.create('Other', 'read').key;

  expect(stored()).toContainEqual(newer);
  expect(stored()).toContainEqual(
    expect.objectContaining({ id: key.id, scope: 'one-project' }),
  );
  expect(keys.list().map(({ id }) => id)).toEqual([other.id, key.id]);
  expect(keys.revoke(newer.id)).toBe(true);
  expect(stored()).not.toContainEqual(newer);
});
