import { beforeEach, describe, expect, it } from 'vitest';

import { clearSecrets, redactSecrets } from '../../diagnostics/utils/redact';
import { fakeKeychain, keychainResult } from '../__tests__/fake-keychain';
import {
  type KeychainCommandRunner,
  KeychainStore,
  type KeychainStoreOptions,
} from './keychain-store';

const OPTIONS: KeychainStoreOptions = {
  service: 'geniro.test',
  what: 'test secret',
  code: 'TEST_KEYCHAIN',
  accountName: 'test id',
  account: /^[a-z0-9-]{1,40}$/,
  value: /^[A-Za-z0-9+/]{4,20000}={0,2}$/,
};
const ACCOUNT = 'acct-1';
const VALUE = 'c2VjcmV0dmFsdWUxMjM0NTY3OA==';
const LONG_VALUE = `${'QUJD'.repeat(2500)}YQ==`;
const OTHER_LONG_VALUE = `${'WFla'.repeat(1000)}YQ==`;

describe('KeychainStore', () => {
  // The redaction registry is process-wide: each case starts with none, so a
  // mask can only come from the call under test.
  beforeEach(() => clearSecrets());

  it('writes the value through stdin, and never puts it on the argv', async () => {
    const keychain = fakeKeychain();

    await new KeychainStore(keychain.run, OPTIONS).write(ACCOUNT, VALUE);

    expect(keychain.items.get(`geniro.test|${ACCOUNT}`)).toBe(VALUE);
    expect(keychain.calls.find((call) => call.args[0] === '-i')?.stdin).toBe(
      `add-generic-password -U -s geniro.test -a ${ACCOUNT} -w ${VALUE}\n`,
    );
    for (const call of keychain.calls) {
      expect(call.command).toBe('/usr/bin/security');
      expect(call.args.join(' ')).not.toContain(VALUE);
    }
  });

  it('keeps a value longer than one security line, and reads the same value back', async () => {
    const keychain = fakeKeychain();
    const store = new KeychainStore(keychain.run, OPTIONS);

    await store.write(ACCOUNT, LONG_VALUE);

    expect(await store.read(ACCOUNT)).toBe(LONG_VALUE);
    for (const call of keychain.calls) {
      expect(call.args.join(' ')).not.toContain('QUJD');
    }
  });

  it('leaves nothing of a long value behind once a short one replaces it or it is deleted', async () => {
    const keychain = fakeKeychain();
    const store = new KeychainStore(keychain.run, OPTIONS);

    await store.write(ACCOUNT, LONG_VALUE);
    await store.write(ACCOUNT, VALUE);

    expect([...keychain.items]).toEqual([[`geniro.test|${ACCOUNT}`, VALUE]]);

    await store.write(ACCOUNT, LONG_VALUE);
    await store.delete(ACCOUNT);

    expect(keychain.items.size).toBe(0);
  });

  it('fails the read of a long value that lost one of its parts', async () => {
    const keychain = fakeKeychain();
    const store = new KeychainStore(keychain.run, OPTIONS);
    await store.write(ACCOUNT, LONG_VALUE);
    const [part] = [...keychain.items.keys()].filter(
      (key) => key !== `geniro.test|${ACCOUNT}`,
    );
    keychain.items.delete(part ?? '');

    await expect(store.read(ACCOUNT)).rejects.toThrow(/could not be read/);
  });

  it('masks every part of a long value before the Keychain is asked to keep it', async () => {
    const lines: string[] = [];
    const forgetful: KeychainCommandRunner = (call) => {
      lines.push(...(call.stdin ?? '').split('\n'));
      return Promise.resolve(keychainResult({}));
    };

    await expect(
      new KeychainStore(forgetful, OPTIONS).write(ACCOUNT, LONG_VALUE),
    ).rejects.toThrow();

    const parts = lines
      .map((line) => / -w ([A-Za-z0-9+/=]{12,})$/.exec(line)?.[1])
      .filter((part) => part !== undefined);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(redactSecrets(`part ${part}`)).not.toContain(part);
    }
  });

  it('keeps the long value it had when a write of another is cut short', async () => {
    const keychain = fakeKeychain();
    const store = new KeychainStore(keychain.run, OPTIONS);
    await store.write(ACCOUNT, LONG_VALUE);
    const cutShort: KeychainCommandRunner = (call) =>
      call.args[0] === '-i'
        ? keychain
            .run({ ...call, stdin: (call.stdin ?? '').split('\n')[0] })
            .then(() => keychainResult({ code: 1, stderr: 'killed' }))
        : keychain.run(call);

    await expect(
      new KeychainStore(cutShort, OPTIONS).write(ACCOUNT, OTHER_LONG_VALUE),
    ).rejects.toThrow(/killed/);

    expect(await store.read(ACCOUNT)).toBe(LONG_VALUE);
  });

  it('replaces a long value with a shorter long one, keeping only the new parts', async () => {
    const keychain = fakeKeychain();
    const store = new KeychainStore(keychain.run, OPTIONS);

    await store.write(ACCOUNT, LONG_VALUE);
    await store.write(ACCOUNT, OTHER_LONG_VALUE);

    expect(await store.read(ACCOUNT)).toBe(OTHER_LONG_VALUE);
    expect([...keychain.items.values()].join('')).not.toContain('QUJD');
  });

  it.each([2999, 3000, 3001, 6000, 6001, 19996])(
    'reads back a value of %i characters',
    async (length) => {
      const store = new KeychainStore(fakeKeychain().run, OPTIONS);
      const value = 'Wg'.repeat(length).slice(0, length);

      await store.write(ACCOUNT, value);

      expect(await store.read(ACCOUNT)).toBe(value);
    },
  );

  it('fails a write the Keychain did not keep, judged by reading the item back', async () => {
    const keychain = fakeKeychain();
    const dropping: KeychainCommandRunner = (call) =>
      call.args[0] === '-i'
        ? Promise.resolve(keychainResult({}))
        : keychain.run(call);

    await expect(
      new KeychainStore(dropping, OPTIONS).write(ACCOUNT, VALUE),
    ).rejects.toThrow(/could not be saved/);
  });

  it('fails a write whose security line reported an error, even when the item reads back', async () => {
    const keychain = fakeKeychain();
    const failing: KeychainCommandRunner = (call) => {
      const done = keychain.run(call);
      return call.args[0] === '-i'
        ? done.then(() =>
            keychainResult({ code: 1, stderr: 'security: bad line' }),
          )
        : done;
    };

    await expect(
      new KeychainStore(failing, OPTIONS).write(ACCOUNT, VALUE),
    ).rejects.toThrow(/bad line/);
  });

  it('refuses a malformed account or value before the Keychain is called', async () => {
    const keychain = fakeKeychain();
    const store = new KeychainStore(keychain.run, OPTIONS);

    await expect(store.write('acct -w x', VALUE)).rejects.toThrow(/test id/);
    await expect(store.write(ACCOUNT, `${VALUE} -w x`)).rejects.toThrow(
      /test secret/,
    );
    await expect(store.read('acct\nx')).rejects.toThrow(/test id/);
    await expect(store.delete('Acct')).rejects.toThrow(/test id/);

    expect(keychain.calls).toHaveLength(0);
  });

  it('registers a value it writes before the read-back can fail', async () => {
    // A Keychain that keeps nothing: the read-back fails, so only the write's
    // own registration can mask the value afterwards.
    const forgetful: KeychainCommandRunner = () =>
      Promise.resolve(keychainResult({}));
    await expect(
      new KeychainStore(forgetful, OPTIONS).write(ACCOUNT, VALUE),
    ).rejects.toThrow();

    expect(redactSecrets(`token ${VALUE}`)).not.toContain(VALUE);
  });

  it('reads the value back, and registers it so the debug log masks it', async () => {
    const keychain = fakeKeychain();
    keychain.items.set(`geniro.test|${ACCOUNT}`, VALUE);
    expect(redactSecrets(`token ${VALUE}`)).toContain(VALUE);

    expect(await new KeychainStore(keychain.run, OPTIONS).read(ACCOUNT)).toBe(
      VALUE,
    );

    expect(redactSecrets(`token ${VALUE}`)).not.toContain(VALUE);
  });

  it('reads a missing item as null, and a value the store would not write as an error', async () => {
    const keychain = fakeKeychain();
    const store = new KeychainStore(keychain.run, OPTIONS);
    expect(await store.read(ACCOUNT)).toBeNull();

    keychain.items.set(`geniro.test|${ACCOUNT}`, 'not a secret');
    await expect(store.read(ACCOUNT)).rejects.toThrow(/could not be read/);
  });

  it('deletes idempotently: an item already gone is a success', async () => {
    const keychain = fakeKeychain();
    keychain.items.set(`geniro.test|${ACCOUNT}`, VALUE);
    const store = new KeychainStore(keychain.run, OPTIONS);

    await store.delete(ACCOUNT);
    await store.delete(ACCOUNT);

    expect(keychain.items.has(`geniro.test|${ACCOUNT}`)).toBe(false);
  });

  it('fails a delete the Keychain refused for another reason', async () => {
    const refusing: KeychainCommandRunner = () =>
      Promise.resolve(keychainResult({ code: 1, stderr: 'locked' }));

    await expect(
      new KeychainStore(refusing, OPTIONS).delete(ACCOUNT),
    ).rejects.toThrow(/could not be removed from the Keychain: locked/);
  });
});
