import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { redactSecrets } from '../../diagnostics/utils/redact';
import { MachineKeys } from './machine-keys.service';

let folder: string;
let loaded: string[];
let takes: boolean;
let ended: number;
let keys: MachineKeys;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'geniro-keys-'));
  loaded = [];
  takes = true;
  ended = 0;
  keys = new MachineKeys(
    { secretsFile: join(folder, 'secrets.json') },
    async (privateKey) => {
      loaded.push(privateKey);
      return takes
        ? {
            socket: '/of/this/daemon',
            end: () => {
              ended += 1;
            },
          }
        : null;
    },
  );
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** What OpenSSH itself reads out of a private key. */
function publicHalf(privateKey: string): string {
  const file = join(folder, 'read-by-ssh-keygen');
  writeFileSync(file, privateKey, { mode: 0o600 });
  return execFileSync('ssh-keygen', ['-y', '-f', file], {
    encoding: 'utf8',
  }).trim();
}

describe('MachineKeys', () => {
  it('gives an agent a key OpenSSH reads, and answers with its public half alone', async () => {
    const key = await keys.create();
    const agent = await keys.load({ key: { id: key.id } });

    expect(publicHalf(loaded[0]!)).toBe(key.publicKey);
    expect(Object.keys(agent)).toEqual(['id', 'socket']);
    expect(Object.keys(key)).toEqual(['id', 'publicKey']);
    const kept = Object.values(
      (
        JSON.parse(
          readFileSync(join(folder, 'secrets.json'), 'utf8'),
        ) as Record<string, Record<string, string>>
      )['geniro.machine']!,
    );
    expect(kept).toHaveLength(1);
    expect(redactSecrets(`a line with ${kept[0]}`)).not.toContain(kept[0]);
  });

  it('hands over the key of a connection line without keeping it', async () => {
    const once = 'A'.repeat(43);
    await keys.load({ key: { once } });
    expect(publicHalf(loaded[0]!)).toMatch(/^ssh-ed25519 /);
    expect(redactSecrets(once)).not.toContain(once);
    expect(() => readFileSync(join(folder, 'secrets.json'))).toThrow();
  });

  it('refuses a deleted key and an agent that does not take one', async () => {
    const { id } = await keys.create();
    takes = false;
    await expect(keys.load({ key: { id } })).rejects.toMatchObject({
      errorCode: 'MACHINE_KEY_NOT_LOADED',
    });
    await keys.delete(id);
    await keys.delete(id);
    await expect(keys.load({ key: { id } })).rejects.toMatchObject({
      errorCode: 'MACHINE_KEY_MISSING',
    });
  });

  it('ends an agent once its connection is made, and every other with the daemon', async () => {
    const { id } = await keys.create();
    const first = await keys.load({ key: { id } });
    await keys.load({ key: { id } });
    keys.end(first.id);
    keys.end(first.id);
    expect(ended).toBe(1);
    keys.onModuleDestroy();
    expect(ended).toBe(2);
  });
});
