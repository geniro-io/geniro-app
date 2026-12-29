import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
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
});
