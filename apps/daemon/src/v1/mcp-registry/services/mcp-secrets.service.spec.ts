import { beforeEach, describe, expect, it } from 'vitest';

import { fakeKeychain } from '../../agents/__tests__/fake-keychain';
import { clearSecrets, redactSecrets } from '../../diagnostics/utils/redact';
import { McpSecretsService } from './mcp-secrets.service';

const LINEAR_ID = 'global/linear';
const DB_ID = 'project/0f8fad5b-d9cb-469f-a165-70867728950e/db';
const KEY = 'sk-live-0123456789abcdef';
const TOKEN = 'Bearer lin_api_0123456789';

describe('McpSecretsService', () => {
  // The redaction registry is process-wide: each case starts with none.
  beforeEach(() => clearSecrets());

  it('adds to the values an item already holds, keeping them', async () => {
    const secrets = new McpSecretsService(fakeKeychain().run);

    await secrets.putSecrets(LINEAR_ID, { env: { API_KEY: KEY } });
    await secrets.putSecrets(LINEAR_ID, { headers: { Authorization: TOKEN } });

    expect(await secrets.read(LINEAR_ID)).toEqual({
      secrets: { env: { API_KEY: KEY }, headers: { Authorization: TOKEN } },
    });
  });

  it('files each server under the geniro.mcp service, by its server id', async () => {
    const keychain = fakeKeychain();
    const secrets = new McpSecretsService(keychain.run);

    await secrets.putSecrets(LINEAR_ID, { env: { API_KEY: KEY } });
    await secrets.putSecrets(DB_ID, {
      env: { DB_PASSWORD: 'pw-0123456789abcd' },
    });

    expect([...keychain.items.keys()].sort()).toEqual(
      [`geniro.mcp|${LINEAR_ID}`, `geniro.mcp|${DB_ID}`].sort(),
    );
  });

  it('sends the base64 bundle on stdin only, never on the argv', async () => {
    const keychain = fakeKeychain();
    await new McpSecretsService(keychain.run).putSecrets(LINEAR_ID, {
      env: { API_KEY: KEY },
    });

    const stored = keychain.items.get(`geniro.mcp|${LINEAR_ID}`) ?? '';
    expect(JSON.parse(Buffer.from(stored, 'base64').toString('utf8'))).toEqual({
      secrets: { env: { API_KEY: KEY }, headers: {} },
    });
    expect(
      keychain.calls.find((call) => call.args[0] === '-i')?.stdin,
    ).toContain(`-w ${stored}\n`);
    for (const call of keychain.calls) {
      expect(call.args.join(' ')).not.toContain(stored);
    }
  });

  it('registers each secret it reads, so the debug log masks it after a restart', async () => {
    const keychain = fakeKeychain();
    await new McpSecretsService(keychain.run).putSecrets(LINEAR_ID, {
      env: { API_KEY: KEY },
    });
    clearSecrets();
    expect(redactSecrets(`key=${KEY}`)).toContain(KEY);

    await new McpSecretsService(keychain.run).read(LINEAR_ID);

    expect(redactSecrets(`key=${KEY}`)).not.toContain(KEY);
  });

  it('reads a server with no item as null, and deletes idempotently', async () => {
    const secrets = new McpSecretsService(fakeKeychain().run);
    expect(await secrets.read(LINEAR_ID)).toBeNull();

    await secrets.putSecrets(LINEAR_ID, { env: { API_KEY: KEY } });
    await secrets.delete(LINEAR_ID);
    await secrets.delete(LINEAR_ID);

    expect(await secrets.read(LINEAR_ID)).toBeNull();
  });
});
