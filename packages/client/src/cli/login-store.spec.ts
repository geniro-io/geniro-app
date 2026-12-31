import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { fileStore } from './login-store.js';

describe('fileStore', () => {
  it('keeps the key where only its user can read it, over a file others could', async () => {
    const path = join(
      mkdtempSync(join(tmpdir(), 'login-')),
      'credentials.json',
    );
    const store = fileStore(path);
    expect(await store.read()).toBeNull();
    writeFileSync(path, 'old', { mode: 0o644 });
    const login = { at: { ssh: 'me@box', port: 47617 }, key: 'k' };

    await store.write(login);

    expect(await store.read()).toEqual(login);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    await store.remove();
    await store.remove();
    expect(await store.read()).toBeNull();
  });

  it('keeps the key it has when the new one cannot be written', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'login-'));
    const store = fileStore(join(folder, 'credentials.json'));
    const login = { at: { ssh: 'me@box', port: 47617 }, key: 'k' };
    await store.write(login);
    const unwritable = { ...login, key: 1n } as unknown as typeof login;
    await expect(store.write(unwritable)).rejects.toThrow();
    chmodSync(folder, 0o500);
    await expect(store.write({ ...login, key: 'new' })).rejects.toThrow();
    chmodSync(folder, 0o700);

    expect(await store.read()).toEqual(login);
    expect(readdirSync(folder)).toEqual(['credentials.json']);
  });
});
