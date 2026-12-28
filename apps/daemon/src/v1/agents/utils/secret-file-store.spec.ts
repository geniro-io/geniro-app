import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { redactSecrets } from '../../diagnostics/utils/redact';
import type { KeychainStoreOptions } from './keychain-store';
import { openSecretStore } from './secret-file-store';

const optionsOf = (service: string): KeychainStoreOptions => ({
  service,
  what: 'server key',
  code: 'TEST_SECRET',
  accountName: 'server id',
  account: /^[a-z]+$/,
  value: /^[A-Za-z0-9]{8,}$/,
});

describe('secrets on a server with no Keychain', () => {
  let secretsFile: string;

  beforeEach(async () => {
    secretsFile = join(
      await mkdtemp(join(tmpdir(), 'secrets-')),
      'secrets.json',
    );
  });

  it('keeps each kind apart in one file only its owner may read', async () => {
    const mcp = openSecretStore({ secretsFile }, optionsOf('geniro.mcp'));
    const share = openSecretStore({ secretsFile }, optionsOf('geniro.share'));
    await mcp.write('linear', 'mcpvalue1');
    await share.write('linear', 'sharevalue1');
    await mcp.delete('linear');

    expect(await mcp.read('linear')).toBeNull();
    expect(await share.read('linear')).toBe('sharevalue1');
    expect(statSync(secretsFile).mode & 0o777).toBe(0o600);
  });

  it('masks a stored value in the log once it was written or read', async () => {
    const store = openSecretStore({ secretsFile }, optionsOf('geniro.mcp'));
    await store.write('linear', 'markedvalue42');

    expect(redactSecrets('token markedvalue42 sent')).not.toContain(
      'markedvalue42',
    );
  });

  it('refuses a file it cannot read instead of calling the secret absent, and leaves it as it is', async () => {
    writeFileSync(secretsFile, '{"geniro.mcp":{"linear":"hidden');
    const store = openSecretStore({ secretsFile }, optionsOf('geniro.mcp'));

    await expect(store.read('linear')).rejects.toMatchObject({
      errorCode: 'TEST_SECRET_FAILED',
    });
    await expect(store.write('linear', 'newvalue1')).rejects.toMatchObject({
      errorCode: 'TEST_SECRET_FAILED',
    });
    expect(readFileSync(secretsFile, 'utf8')).toContain('hidden');
  });

  it('never takes a name of the object itself for a stored secret', async () => {
    const store = openSecretStore({ secretsFile }, optionsOf('geniro.mcp'));
    await store.write('linear', 'mcpvalue1');

    expect(await store.read('constructor')).toBeNull();
  });
});
