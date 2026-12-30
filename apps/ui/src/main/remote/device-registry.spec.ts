import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { DeviceRegistry } from './device-registry';
import { DEVICE_MAX_SIGN_INS } from './remote.types';

const HOME = { host: 'mac.local', home: true };
const LINK = { host: 'one-two.trycloudflare.com', home: false };

let dir: string;
let filePath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'geniro-device-registry-'));
  filePath = join(dir, 'remote-devices.json');
});

function registryAt(now?: () => string): DeviceRegistry {
  return new DeviceRegistry({ filePath, now });
}

describe('DeviceRegistry', () => {
  it('adds a device and hashes the token rather than storing it', () => {
    const registry = registryAt();
    registry.add({ token: 'raw-token', label: 'iPhone' });

    const onDisk = readFileSync(filePath, 'utf8');
    expect(onDisk).toContain(
      createHash('sha256').update('raw-token').digest('hex'),
    );
    expect(onDisk).not.toContain('raw-token');
  });

  it('writes the file atomically at mode 0600', () => {
    const registry = registryAt();
    registry.add({ token: 'raw-token', label: 'iPhone' });

    const mode = statSync(filePath).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it('trims the label', () => {
    const registry = registryAt();
    const device = registry.add({ token: 't', label: '  iPhone 15  ' });
    expect(device.label).toBe('iPhone 15');
  });

  it('lists devices newest first', () => {
    let clockValue = 0;
    const now = () => {
      clockValue += 1;
      return new Date(clockValue * 1000).toISOString();
    };
    const registry = registryAt(now);
    const first = registry.add({ token: 't1', label: 'first' });
    const second = registry.add({ token: 't2', label: 'second' });

    expect(registry.list().map((d) => d.id)).toEqual([second.id, first.id]);
  });

  it('touch updates lastSeenAt for the matching device and nothing else', () => {
    const pairedAt = '2024-01-01T00:00:00.000Z';
    const touchedAt = '2024-01-02T00:00:00.000Z';
    let call = 0;
    const registry = registryAt(() => (call++ === 0 ? pairedAt : touchedAt));
    const device = registry.add({ token: 't', label: 'iPhone' });
    expect(device.pairedAt).toBe(pairedAt);

    registry.touch('t');

    const [reread] = registry.list();
    expect(reread).toBeDefined();
    expect(reread?.pairedAt).toBe(pairedAt);
    expect(reread?.lastSeenAt).toBe(touchedAt);
  });

  it('touch is a no-op for an unknown token', () => {
    const registry = registryAt();
    registry.add({ token: 't', label: 'iPhone' });
    expect(() => registry.touch('does-not-exist')).not.toThrow();
    expect(registry.list()).toHaveLength(1);
  });

  it('revokes a device and reports whether one was removed', () => {
    const registry = registryAt();
    const device = registry.add({ token: 't', label: 'iPhone' });

    expect(registry.revoke('does-not-exist')).toBe(false);
    expect(registry.revoke(device.id)).toBe(true);
    expect(registry.list()).toHaveLength(0);
  });

  it('signs a token in on its own address alone', () => {
    const registry = registryAt();
    const device = registry.add({
      token: 'the-real-token',
      label: 'iPhone',
      host: 'mac.local',
    });

    expect(registry.signedIn('the-real-token', HOME)?.id).toBe(device.id);
    expect(registry.signedIn('wrong-token', HOME)).toBeNull();
    expect(
      registry.signedIn('the-real-token', { host: '10.0.0.7', home: true }),
    ).toBeNull();
    expect(registry.signedIn('the-real-token', LINK)).toBeNull();
  });

  it('keeps every device of an older file, and binds its sign-in to the first home address it is used on', () => {
    const old = ['one', 'two'].map((id) => ({
      id,
      tokenHash: createHash('sha256').update(id).digest('hex'),
      label: 'iPhone',
      pairedAt: '2024-01-01T00:00:00.000Z',
      lastSeenAt: '2024-02-01T00:00:00.000Z',
    }));
    writeFileSync(filePath, JSON.stringify(old), 'utf8');
    const registry = registryAt();

    expect(registry.signedIn('one', LINK)).toBeNull();
    expect(registry.signedIn('one', HOME)?.id).toBe('one');
    expect(
      registry.signedIn('one', { host: '10.0.0.7', home: true }),
    ).toBeNull();
    expect(registry.signedIn('one', HOME)?.id).toBe('one');
    expect(registry.list()).toEqual(
      old.map(({ tokenHash: _hash, ...device }) => device),
    );
  });

  it('keeps the sign-ins a joined device uses once it holds more than its share', () => {
    let clock = 0;
    const registry = registryAt(() => new Date((clock += 1000)).toISOString());
    const home = registry.add({
      token: 'home',
      label: 'iPhone',
      host: 'mac.local',
    });
    for (let link = 0; link < DEVICE_MAX_SIGN_INS + 3; link += 1) {
      const host = `link-${link}.trycloudflare.com`;
      const added = registry.add({
        token: `link-${link}`,
        label: 'iPhone',
        host,
      });
      registry.touch('home');
      expect(registry.join(added.id, home.id)).toBe(true);
    }

    const last = DEVICE_MAX_SIGN_INS + 2;
    const on = (link: number) => ({
      host: `link-${link}.trycloudflare.com`,
      home: false,
    });
    expect(registry.list()).toHaveLength(1);
    expect(registry.signedIn('home', HOME)?.id).toBe(home.id);
    expect(registry.signedIn(`link-${last}`, on(last))?.id).toBe(home.id);
    expect(registry.signedIn('link-0', on(0))).toBeNull();
  });

  it('reads an unreadable file as empty rather than throwing', () => {
    writeFileSync(filePath, '{ not valid json', 'utf8');
    const registry = registryAt();
    expect(registry.list()).toEqual([]);
  });

  it('reads a file holding something other than an array as empty', () => {
    writeFileSync(filePath, JSON.stringify({ devices: [] }), 'utf8');
    const registry = registryAt();
    expect(registry.list()).toEqual([]);
  });

  it('salvages entry by entry: one malformed device costs only itself', () => {
    const good = {
      id: 'good-id',
      tokenHash: 'a'.repeat(64),
      label: 'Good phone',
      pairedAt: '2024-01-01T00:00:00.000Z',
      lastSeenAt: '2024-01-01T00:00:00.000Z',
    };
    const onDisk = [
      good,
      { id: 'missing-hash', label: 'no hash', pairedAt: 'x', lastSeenAt: 'x' },
      { ...good, id: 'bad-hash', tokenHash: 'not-hex' },
      { ...good, id: 'bad-date', pairedAt: 'not-a-date' },
      'a bare string, not even an object',
      null,
    ];
    writeFileSync(filePath, JSON.stringify(onDisk), 'utf8');

    const registry = registryAt();
    expect(registry.list().map((d) => d.id)).toEqual(['good-id']);
  });

  it('de-duplicates ids on read, keeping the first occurrence', () => {
    const first = {
      id: 'dup',
      tokenHash: 'a'.repeat(64),
      label: 'First',
      pairedAt: '2024-01-01T00:00:00.000Z',
      lastSeenAt: '2024-01-01T00:00:00.000Z',
    };
    const second = { ...first, label: 'Second' };
    writeFileSync(filePath, JSON.stringify([first, second]), 'utf8');

    const registry = registryAt();
    const list = registry.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.label).toBe('First');
  });
});
