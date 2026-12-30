import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { DeviceRegistry } from './device-registry';
import {
  DEVICE_MAX_PUBLIC_SIGN_INS,
  DEVICE_USED_EVERY_MS,
} from './remote.types';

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

  it('writes its files atomically at mode 0600', () => {
    const registry = registryAt();
    registry.add({ token: 'raw-token', label: 'iPhone' });

    for (const name of ['remote-devices.json', 'remote-sign-ins.json']) {
      expect(statSync(join(dir, name)).mode & 0o777).toBe(0o600);
    }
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

    expect(registry.revoke(['does-not-exist'])).toBe(false);
    expect(registry.revoke([device.id])).toBe(true);
    expect(registry.list()).toHaveLength(0);
  });

  it('signs a token in on its own address alone', () => {
    const registry = registryAt();
    const device = registry.add({
      token: 'the-real-token',
      label: 'iPhone',
      address: HOME,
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

  it('keeps the sign-in at home through any number of links, and the links it used last', () => {
    let clock = 0;
    const registry = registryAt(() => new Date((clock += 1000)).toISOString());
    const on = (link: number) => ({
      host: `link-${link}.trycloudflare.com`,
      home: false,
    });
    const home = registry.add({
      token: 'home',
      label: 'iPhone',
      address: HOME,
    });
    const last = DEVICE_MAX_PUBLIC_SIGN_INS + 2;
    for (let link = 0; link <= last; link += 1) {
      const token = `link-${link}`;
      registry.add({ token, label: 'iPhone', address: on(link) });
      expect(registry.join(token, home.id)).toBe(true);
    }

    expect(registry.list()).toHaveLength(1);
    expect(registry.signedIn('home', HOME)?.id).toBe(home.id);
    expect(registry.signedIn(`link-${last}`, on(last))?.id).toBe(home.id);
    expect(registry.signedIn('link-0', on(0))).toBeNull();
  });

  it('moves the sign-in that joins, and leaves the others of its row where they are', () => {
    const registry = registryAt();
    const other = { host: '10.0.0.7', home: true };
    const [first, second] = ['first', 'second'].map((token) =>
      registry.add({ token, label: 'iPhone', address: HOME }),
    );
    registry.add({ token: 'guest', label: 'iPhone', address: other });
    registry.join('guest', first!.id);

    expect(registry.join('first', second!.id)).toBe(true);

    expect(registry.signedIn('first', HOME)?.id).toBe(second!.id);
    expect(registry.signedIn('guest', other)?.id).toBe(first!.id);
  });

  it('joins no phone to an owner’s record, nor an owner to a phone’s, and keeps who the owner is', () => {
    const registry = registryAt();
    const owner = registry.add({
      token: 'mac',
      label: 'Macintosh',
      owner: true,
      accessId: 'key-1',
    });
    const phone = registry.add({
      token: 'phone',
      label: 'iPhone',
      address: HOME,
    });

    expect(registry.join('phone', owner.id)).toBe(false);
    expect(registry.join('mac', phone.id)).toBe(false);

    expect(registry.signedIn('phone', HOME)).toEqual(phone);
    expect(registry.signedIn('mac', HOME)).toMatchObject({
      id: owner.id,
      owner: true,
      accessId: 'key-1',
    });
  });

  it('writes a use down once a minute, however many requests come', () => {
    let now = 0;
    const registry = registryAt(() => new Date(now).toISOString());
    registry.add({ token: 't', label: 'iPhone' });
    const usedAt = (): number => Date.parse(registry.list()[0]!.lastSeenAt);

    now = DEVICE_USED_EVERY_MS - 1;
    registry.touch('t');
    expect(usedAt()).toBe(0);
    now = DEVICE_USED_EVERY_MS;
    registry.touch('t');
    expect(usedAt()).toBe(DEVICE_USED_EVERY_MS);
  });

  it('changes nothing when the details beside the list cannot be written', () => {
    const registry = registryAt();
    const [one, two] = ['one', 'two'].map((token) =>
      registry.add({ token, label: 'iPhone', address: HOME }),
    );
    mkdirSync(join(dir, 'remote-sign-ins.json.tmp'));

    expect(() => registry.join('one', two!.id)).toThrow();
    expect(registry.signedIn('one', HOME)?.id).toBe(one!.id);
  });

  it('removes none of several devices when the file cannot be written', () => {
    const registry = registryAt();
    const ids = ['a', 'b'].map(
      (token) => registry.add({ token, label: 'iPhone' }).id,
    );
    mkdirSync(`${filePath}.tmp`);

    expect(() => registry.revoke(ids)).toThrow();
    expect(registry.list()).toHaveLength(2);
  });

  describe('a version from before a device held several sign-ins, put back', () => {
    const KEYS = ['id', 'tokenHash', 'label', 'pairedAt', 'lastSeenAt'];
    type Row = Record<string, unknown>;

    /** What it reads: the rows whose every key it knows is there, and those keys alone. */
    const readBefore = (): Row[] =>
      (JSON.parse(readFileSync(filePath, 'utf8')) as Row[])
        .filter((row) => KEYS.every((key) => typeof row[key] === 'string'))
        .map((row) => Object.fromEntries(KEYS.map((key) => [key, row[key]])));
    const writeBefore = (rows: Row[]): void =>
      writeFileSync(filePath, JSON.stringify(rows), 'utf8');
    const row = (id: string): Row => ({
      id,
      tokenHash: createHash('sha256').update(id).digest('hex'),
      label: 'iPhone',
      pairedAt: '2024-01-01T00:00:00.000Z',
      lastSeenAt: '2024-02-01T00:00:00.000Z',
    });

    it('lets every phone in, and the devices outlive its writes and its removals', () => {
      writeBefore([row('one'), row('two'), row('three')]);
      const registry = registryAt();
      registry.signedIn('one', HOME);
      registry.add({ token: 'link', label: 'iPhone', address: LINK });
      registry.join('link', 'two');

      const hash = (token: string): string =>
        createHash('sha256').update(token).digest('hex');
      expect(readBefore().map((entry) => entry.tokenHash)).toEqual(
        expect.arrayContaining(['one', 'two', 'three', 'link'].map(hash)),
      );

      writeBefore([
        row('added-there'),
        ...readBefore().filter((entry) => entry.id !== 'three'),
      ]);

      const back = registryAt();
      const ids = back.list().map(({ id }) => id);
      expect(ids).toEqual(
        expect.arrayContaining(['one', 'two', 'added-there']),
      );
      expect(ids).not.toContain('three');
      expect(back.signedIn('one', HOME)?.id).toBe('one');
      expect(back.signedIn('two', HOME)?.id).toBe('two');
      expect(back.signedIn('added-there', HOME)?.id).toBe('added-there');
      expect(back.signedIn('three', HOME)).toBeNull();
      expect(back.signedIn('link', LINK)?.id).toBe('two');
      expect(back.signedIn('link', HOME)).toBeNull();
      expect(
        back.signedIn('link', { ...LINK, host: 'other.trycloudflare.com' }),
      ).toBeNull();

      back.touch('added-there');
      expect(registryAt().signedIn('link', LINK)?.id).toBe('two');
    });

    it('brings back no sign-in on a link that was removed there', () => {
      const registry = registryAt();
      const link = registry.add({
        token: 'link',
        label: 'iPhone',
        address: LINK,
      });
      registry.add({ token: 'home', label: 'iPhone', address: HOME });

      writeBefore(readBefore().filter((entry) => entry.id !== link.id));

      const back = registryAt();
      expect(back.signedIn('link', LINK)).toBeNull();
      expect(back.list()).toHaveLength(1);
      back.revoke(back.list().map(({ id }) => id));
      expect(back.list()).toHaveLength(0);
    });

    it.each([
      ['is gone', null],
      ['is damaged', '{ not json'],
      ['names no address one can read', 'bad-host'],
    ])(
      'keeps every phone at home when what it could not drop %s',
      (_how, content) => {
        const { id } = registryAt().add({
          token: 'home',
          label: 'iPhone',
          address: HOME,
        });
        writeBefore(readBefore());
        const details = join(dir, 'remote-sign-ins.json');
        if (content === null) {
          rmSync(details);
        } else {
          writeFileSync(
            details,
            content === 'bad-host'
              ? JSON.stringify({ [id]: { device: id, host: 7 } })
              : content,
            'utf8',
          );
        }

        expect(registryAt().signedIn('home', HOME)?.id).toBe(id);
      },
    );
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
