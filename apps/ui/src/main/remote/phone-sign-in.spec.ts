import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { connect as netConnect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  isOldRemoteDevice,
  REMOTE_CSRF_HEADER,
  REMOTE_DEVICE_OLD_AFTER_MS,
  REMOTE_ROUTE_BRIDGE,
  REMOTE_ROUTE_EVENTS,
  REMOTE_ROUTE_PAIR,
  REMOTE_ROUTE_PAIR_DEVICE,
  REMOTE_ROUTE_SESSION,
  REMOTE_SESSION_COOKIE,
  type RemotePairedState,
  type RemoteTunnelState,
  TUNNEL_OFF,
} from '../../shared/remote';
import { ALLOW_REMOTELY, IpcRegistry } from '../ipc-registry';
import { DeviceRegistry } from './device-registry';
import { Pairing } from './pairing';
import { PAIRING_MAX_ATTEMPTS, PAIRING_SAME_DEVICE_MS } from './remote.types';
import { RemoteAccess } from './remote-access';
import { RemoteTunnel } from './tunnel';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const PIXEL =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const HOME = '192.168.1.42';
const LINKS = ['one', 'two', 'three'].map(
  (name) => `${name}.trycloudflare.com`,
);

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

interface Answer {
  status: number;
  body: string;
  cookie: string | null;
}

/** The whole gateway over a tunnel whose public name the test opens and closes. */
class Mac {
  link: string | null = null;
  readonly filePath = join(
    mkdtempSync(join(tmpdir(), 'geniro-phone-sign-in-')),
    'remote-devices.json',
  );
  readonly registry = new DeviceRegistry({ filePath: this.filePath });
  readonly bridged = vi.fn(() => 'value');
  access!: RemoteAccess;
  port!: number;

  async start(): Promise<void> {
    const daemon = await this.startDaemon();
    const tunnel = new RemoteTunnel({ resolveBin: () => null });
    vi.spyOn(tunnel, 'state').mockImplementation((): RemoteTunnelState =>
      this.link === null
        ? TUNNEL_OFF
        : { ...TUNNEL_OFF, status: 'open', url: `https://${this.link}` },
    );
    vi.spyOn(tunnel, 'allowedHosts').mockImplementation(() =>
      this.link === null ? [] : ['*.trycloudflare.com'],
    );
    const ipcRegistry = new IpcRegistry();
    ipcRegistry.register('test:channel', ALLOW_REMOTELY, this.bridged);
    this.access = new RemoteAccess({
      ipcRegistry,
      daemonHandle: () => ({
        host: '127.0.0.1',
        port: daemon,
        token: 'daemon-secret',
        version: '1.0.0',
        startedAt: new Date(0).toISOString(),
      }),
      pairing: new Pairing(),
      deviceRegistry: this.registry,
      tunnel,
      readSettings: () => ({ remoteAccessEnabled: true }),
      staticRoot: mkdtempSync(join(tmpdir(), 'geniro-phone-sign-in-static-')),
      gatewayOverrides: {
        preferredPort: 0,
        allowedHostNames: ['test-mac'],
        twelveHourClock: () => true,
      },
    });
    await this.access.sync();
    cleanups.push(() => this.access.stop());
    this.port = this.access.state().port!;
  }

  private async startDaemon(): Promise<number> {
    const held: Socket[] = [];
    const daemon: Server = createServer((_req, res) => res.end('{}'));
    daemon.on('upgrade', (_req, socket: Socket) => {
      held.push(socket);
      socket.on('error', () => socket.destroy());
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n',
      );
    });
    await new Promise<void>((resolve) => {
      daemon.listen(0, '127.0.0.1', resolve);
    });
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          held.forEach((socket) => socket.destroy());
          daemon.closeAllConnections();
          daemon.close(() => resolve());
        }),
    );
    return (daemon.address() as { port: number }).port;
  }

  /** Until the returned call, the device list can be read and not written. */
  refuseWrites(): () => void {
    const tmp = `${this.filePath}.tmp`;
    mkdirSync(tmp);
    return () => rmSync(tmp, { recursive: true });
  }

  /** Puts a file in place with one device of an older version, last used `ago`. */
  seed(token: string, ago: number): void {
    const usedAt = new Date(Date.now() - ago).toISOString();
    const tokenHash = createHash('sha256').update(token).digest('hex');
    writeFileSync(
      this.filePath,
      JSON.stringify([
        {
          id: token,
          tokenHash,
          label: IPHONE,
          pairedAt: usedAt,
          lastSeenAt: usedAt,
        },
      ]),
    );
  }

  get key(): string {
    return this.access.state().pairingKey!;
  }

  get code(): string {
    return this.access.state().pairingCode!;
  }
}

/** One browser: a cookie jar per host, as every browser keeps it. */
class Phone {
  private readonly cookies = new Map<string, string>();

  constructor(
    private readonly mac: Mac,
    private readonly userAgent = IPHONE,
  ) {}

  cookieOn(host: string): string {
    return this.cookies.get(host) ?? '';
  }

  send(
    host: string,
    path: string,
    body?: unknown,
    cookie = this.cookieOn(host),
  ): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: this.mac.port,
          path,
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            host,
            cookie,
            'user-agent': this.userAgent,
            [REMOTE_CSRF_HEADER]: '1',
          },
        },
        (res) => {
          const answer = (text: string): void => {
            const planted = res.headers['set-cookie']?.[0]?.split(';')[0];
            if (planted !== undefined) {
              this.cookies.set(host, planted);
            }
            resolve({
              status: res.statusCode ?? 0,
              body: text,
              cookie: planted ?? null,
            });
          };
          if (res.headers['content-type'] === 'text/event-stream') {
            answer('');
            res.destroy();
            return;
          }
          let text = '';
          res.on('data', (chunk: Buffer) => (text += chunk.toString('utf8')));
          res.on('end', () => answer(text));
        },
      );
      req.on('error', reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }

  async pair(host: string, proof: object): Promise<RemotePairedState> {
    const answer = await this.send(host, REMOTE_ROUTE_PAIR, proof);
    expect(answer.status).toBe(200);
    return JSON.parse(answer.body) as RemotePairedState;
  }

  isDevice(host: string, deviceId: string | null): Promise<Answer> {
    return this.send(host, REMOTE_ROUTE_PAIR_DEVICE, { deviceId });
  }

  async paired(host: string, cookie?: string): Promise<boolean> {
    const { body } = await this.send(
      host,
      REMOTE_ROUTE_SESSION,
      undefined,
      cookie,
    );
    return (JSON.parse(body) as { paired: boolean }).paired;
  }

  /** A `/ws` handshake; null when it was refused, else what settles once the socket is ended. */
  socket(
    host: string,
    cookie = this.cookieOn(host),
  ): Promise<{ closed: Promise<void>; close: () => void } | null> {
    return new Promise((resolve) => {
      const socket = netConnect(this.mac.port, '127.0.0.1', () => {
        socket.write(
          [
            'GET /ws/?EIO=4&transport=websocket HTTP/1.1',
            `Host: ${host}`,
            `Cookie: ${cookie}`,
            'Connection: Upgrade',
            'Upgrade: websocket',
            '',
            '',
          ].join('\r\n'),
        );
      });
      cleanups.push(() => {
        socket.destroy();
      });
      const closed = new Promise<void>((resolveClosed) => {
        socket.once('close', () => {
          resolveClosed();
          resolve(null);
        });
      });
      socket.on('error', () => undefined);
      socket.once('data', () =>
        resolve({ closed, close: () => socket.destroy() }),
      );
    });
  }

  /** What each way in answers: refused everywhere or open everywhere. */
  async waysIn(host: string, cookie = this.cookieOn(host)): Promise<string[]> {
    const open: string[] = [];
    if (await this.paired(host, cookie)) {
      open.push('session');
    }
    const calls = [
      ['v1', '/v1/chats', undefined],
      ['bridge', REMOTE_ROUTE_BRIDGE, { channel: 'test:channel', args: [] }],
      ['events', REMOTE_ROUTE_EVENTS, undefined],
    ] as const;
    for (const [name, path, body] of calls) {
      if ((await this.send(host, path, body, cookie)).status === 200) {
        open.push(name);
      }
    }
    if ((await this.socket(host, cookie)) !== null) {
      open.push('ws');
    }
    return open;
  }
}

const EVERY_WAY = ['session', 'v1', 'bridge', 'events', 'ws'];

let mac: Mac;
let phone: Phone;

beforeEach(async () => {
  mac = new Mac();
  await mac.start();
  phone = new Phone(mac);
});

describe('a phone that scans the code of one new link after another', () => {
  it('stays one device, is let in without the number, and is asked once a link which device it is', async () => {
    for (const [index, link] of LINKS.entries()) {
      mac.link = link;
      const { similar } = await phone.pair(link, { key: mac.key });
      expect(similar).toHaveLength(index === 0 ? 0 : 1);
      if (similar[0]) {
        expect((await phone.isDevice(link, similar[0].id)).status).toBe(200);
      }
      expect(await phone.waysIn(link)).toEqual(EVERY_WAY);
    }
    expect(mac.access.state().devices).toHaveLength(1);
  });

  it('spends nothing when this address is signed in already', async () => {
    await phone.pair(HOME, { key: mac.key });
    const { key } = mac;

    await phone.pair(HOME, { key });

    expect(mac.key).toBe(key);
    expect(mac.access.state().devices).toHaveLength(1);
  });
});

describe('what does not let a phone in', () => {
  it('refuses a copied link until its number is typed', async () => {
    mac.link = LINKS[0]!;
    expect(await phone.waysIn(mac.link)).toEqual([]);

    await phone.pair(mac.link, { code: mac.code });
    expect(await phone.waysIn(mac.link)).toEqual(EVERY_WAY);
  });

  it('refuses a used, a replaced and an expired key, and counts none of them against the number', async () => {
    const used = mac.key;
    await phone.pair(HOME, { key: used });
    const replaced = mac.key;
    mac.access.regenerateCode();
    const expired = mac.key;
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 11 * 60_000);

    const stranger = new Phone(mac);
    for (let round = 0; round < PAIRING_MAX_ATTEMPTS; round += 1) {
      for (const key of [used, replaced, expired]) {
        const answer = await stranger.send(HOME, REMOTE_ROUTE_PAIR, { key });
        expect(answer.status).toBe(401);
        expect(answer.cookie).toBeNull();
      }
    }

    await stranger.pair(HOME, { code: mac.code });
  });

  it('replaces the key together with the number, whichever of them was used', async () => {
    const { key, code } = mac;
    await phone.pair(HOME, { code });
    expect(mac.key).not.toBe(key);

    const next = mac.code;
    await new Phone(mac).pair(HOME, { key: mac.key });
    expect(mac.code).not.toBe(next);
  });

  it('refuses the sign-in of a closed link on every way in: on the next link, at home, and under the old name', async () => {
    const [closed, open] = LINKS as [string, string];
    mac.link = closed;
    await phone.pair(closed, { key: mac.key });
    const cookie = phone.cookieOn(closed);
    expect(await phone.waysIn(closed)).toEqual(EVERY_WAY);

    mac.link = open;
    for (const host of [
      open,
      closed,
      HOME,
      'test-mac',
      `${HOME}:${mac.port}`,
    ]) {
      expect(await phone.waysIn(host, cookie)).toEqual([]);
    }
    mac.link = null;
    expect((await phone.send(closed, REMOTE_ROUTE_SESSION)).status).toBe(403);
  });

  it('knows the phone again when the same public address opens once more, until it is removed', async () => {
    mac.link = LINKS[0]!;
    const { deviceId } = await phone.pair(mac.link, { key: mac.key });
    mac.link = null;
    mac.link = LINKS[0]!;
    expect(await phone.waysIn(mac.link)).toEqual(EVERY_WAY);

    mac.access.revokeDevice(deviceId!);
    expect(await phone.waysIn(mac.link)).toEqual([]);
  });

  it('pairs nobody on a public name that is not the link open now, and spends neither the key nor the number', async () => {
    mac.link = LINKS[0]!;
    const { key, code } = mac;
    for (const proof of [{ key }, { code }]) {
      const answer = await phone.send(LINKS[1]!, REMOTE_ROUTE_PAIR, proof);
      expect(answer.status).toBe(403);
    }
    expect(mac.key).toBe(key);
    expect(mac.access.state().devices).toHaveLength(0);
  });
});

describe('the question which device it is', () => {
  it('leaves a new row for “new device” and for a closed page, and asks nothing with no device of the kind', async () => {
    expect((await phone.pair(HOME, { key: mac.key })).similar).toEqual([]);
    const android = new Phone(mac, PIXEL);
    expect((await android.pair(HOME, { key: mac.key })).similar).toEqual([]);

    const second = new Phone(mac);
    expect((await second.pair(HOME, { key: mac.key })).similar).toHaveLength(1);
    expect((await second.isDevice(HOME, null)).status).toBe(200);
    const third = new Phone(mac);
    expect((await third.pair(HOME, { key: mac.key })).similar).toHaveLength(2);

    expect(mac.access.state().devices).toHaveLength(4);
    expect(await third.waysIn(HOME)).toEqual(EVERY_WAY);
  });

  it('takes one answer, within five minutes, from the device that just paired, naming one it was offered', async () => {
    const old = new Phone(mac);
    const { deviceId: oldId } = await old.pair(HOME, { key: mac.key });
    const { deviceId: tabletId } = await new Phone(mac, PIXEL).pair(HOME, {
      key: mac.key,
    });
    const rows = (): number => mac.access.state().devices.length;

    const late = new Phone(mac);
    const { deviceId: lateId } = await late.pair(HOME, { key: mac.key });
    const now = Date.now();
    const clock = vi
      .spyOn(Date, 'now')
      .mockReturnValue(now + PAIRING_SAME_DEVICE_MS);
    expect((await late.isDevice(HOME, oldId)).status).toBe(409);
    clock.mockRestore();
    expect((await late.isDevice(HOME, oldId)).status).toBe(409);

    const twice = new Phone(mac);
    await twice.pair(HOME, { key: mac.key });
    expect((await twice.isDevice(HOME, null)).status).toBe(200);
    expect((await twice.isDevice(HOME, oldId)).status).toBe(409);

    const wrong = new Phone(mac);
    await wrong.pair(HOME, { key: mac.key });
    expect((await wrong.isDevice(HOME, tabletId)).status).toBe(409);

    expect((await old.isDevice(HOME, lateId)).status).toBe(409);
    expect((await new Phone(mac).isDevice(HOME, oldId)).status).toBe(401);
    expect(rows()).toBe(5);
  });
});

describe('two phones asked at the same time', () => {
  it('each move alone, one that joined the other included', async () => {
    const { deviceId: known } = await phone.pair(HOME, { key: mac.key });
    const [first, second] = [new Phone(mac), new Phone(mac)];
    const { deviceId: firstId } = await first.pair(HOME, { key: mac.key });
    await second.pair(HOME, { key: mac.key });

    expect((await second.isDevice(HOME, firstId)).status).toBe(200);
    expect((await second.isDevice(HOME, known)).status).toBe(409);
    expect((await first.isDevice(HOME, known)).status).toBe(200);

    const ids = mac.access.state().devices.map(({ id }) => id);
    expect(ids.sort()).toEqual([known, firstId].sort());
    mac.access.revokeDevice(known!);
    expect(await first.waysIn(HOME)).toEqual([]);
    expect(await second.waysIn(HOME)).toEqual(EVERY_WAY);
  });

  it('left unanswered, does not hide the phone from itself on the next link', async () => {
    await phone.pair(HOME, { key: mac.key });
    const next = new Phone(mac);
    mac.link = LINKS[0]!;
    const { deviceId: own } = await next.pair(mac.link, { key: mac.key });

    mac.link = LINKS[1]!;
    const { similar } = await next.pair(mac.link, { key: mac.key });
    expect(similar.map(({ id }) => id)).toContain(own);
    expect((await next.isDevice(mac.link, own)).status).toBe(200);
    expect(mac.access.state().devices).toHaveLength(2);
  });

  it('are told the answer they gave when its reply was lost, and the question again when they scan again', async () => {
    const { deviceId: known } = await phone.pair(HOME, { key: mac.key });
    const next = new Phone(mac);
    await next.pair(HOME, { key: mac.key });
    const again = await next.pair(HOME, { key: mac.key });
    expect(again.similar.map(({ id }) => id)).toEqual([known]);

    await next.isDevice(HOME, known);
    const repeated = await next.isDevice(HOME, known);

    expect(repeated.status).toBe(200);
    expect(JSON.parse(repeated.body)).toEqual({
      paired: true,
      deviceId: known,
    });
    expect(mac.access.state().devices).toHaveLength(1);
  });
});

describe('a device in use', () => {
  const TOKEN = 'old-phone';
  const COOKIE = `${REMOTE_SESSION_COOKIE}=${TOKEN}`;
  const LONG_AGO = REMOTE_DEVICE_OLD_AFTER_MS + 60_000;
  const removeOld = (): number =>
    mac.access.removeOldDevices([TOKEN]).devices.length;

  it.each([
    [
      'a request to the daemon',
      () => phone.send(HOME, '/v1/chats', undefined, COOKIE),
    ],
    ['a live connection', () => phone.socket(HOME, COOKIE)],
  ])('is not old after %s', async (_name, use) => {
    mac.seed(TOKEN, LONG_AGO);
    await use();
    expect(removeOld()).toBe(1);
  });

  it('is not old while a connection from long ago is open, nor right after it closed', async () => {
    mac.seed(TOKEN, LONG_AGO);
    const open = await phone.socket(HOME, COOKIE);
    mac.seed(TOKEN, LONG_AGO);
    expect(removeOld()).toBe(1);

    open!.close();
    await vi.waitFor(() =>
      expect(isOldRemoteDevice(mac.registry.list()[0]!)).toBe(false),
    );
  });
});

describe('a device list that cannot be written', () => {
  const TOKEN = 'old-phone';
  const COOKIE = `${REMOTE_SESSION_COOKIE}=${TOKEN}`;

  it('refuses a sign-in it cannot bind to its address, on every way in, and lets it in later', async () => {
    mac.seed(TOKEN, 0);
    const allowWrites = mac.refuseWrites();

    const session = await phone.send(
      HOME,
      REMOTE_ROUTE_SESSION,
      undefined,
      COOKIE,
    );
    expect(session.status).toBe(500);
    expect(await phone.socket(HOME, COOKIE)).toBeNull();

    allowWrites();
    expect(await phone.waysIn(HOME, COOKIE)).toEqual(EVERY_WAY);
  });

  it('lets a bound phone in though its use cannot be written down', async () => {
    await phone.pair(HOME, { key: mac.key });
    const now = Date.now();
    vi.spyOn(Date.prototype, 'toISOString').mockReturnValue(
      new Date(now + 3_600_000).toJSON(),
    );
    mac.refuseWrites();
    expect(await phone.waysIn(HOME)).toEqual(EVERY_WAY);
  });

  it('keeps the question open until its answer is saved', async () => {
    const { deviceId: known } = await phone.pair(HOME, { key: mac.key });
    const next = new Phone(mac);
    await next.pair(HOME, { key: mac.key });
    const allowWrites = mac.refuseWrites();
    expect((await next.isDevice(HOME, known)).status).toBe(500);

    allowWrites();
    expect((await next.isDevice(HOME, known)).status).toBe(200);
    expect(mac.access.state().devices).toHaveLength(1);
  });

  it('removes and disconnects nobody', async () => {
    const { deviceId } = await phone.pair(HOME, { key: mac.key });
    const open = await phone.socket(HOME);
    const closed = vi.fn();
    void open!.closed.then(closed);
    mac.refuseWrites();

    expect(() => mac.access.revokeDevice(deviceId!)).toThrow();

    expect(await phone.waysIn(HOME)).toEqual(EVERY_WAY);
    expect(closed).not.toHaveBeenCalled();
  });
});

describe('removing devices on the Mac', () => {
  it('drops every connection the device holds, on every address and from before it joined', async () => {
    const { deviceId } = await phone.pair(HOME, { key: mac.key });
    const atHome = await phone.socket(HOME);
    mac.link = LINKS[0]!;
    await phone.pair(mac.link, { key: mac.key });
    const beforeJoin = await phone.socket(mac.link);
    await phone.isDevice(mac.link, deviceId);
    await beforeJoin!.closed;
    const onLink = await phone.socket(mac.link);
    const other = new Phone(mac, PIXEL);
    await other.pair(HOME, { key: mac.key });

    mac.access.revokeDevice(deviceId!);

    await Promise.all([atHome!.closed, onLink!.closed]);
    expect(await phone.waysIn(HOME)).toEqual([]);
    expect(await phone.waysIn(mac.link)).toEqual([]);
    expect(await other.waysIn(HOME)).toEqual(EVERY_WAY);
  });

  it('removes the old devices it was asked to, keeping one used since, one it was not and an owner’s', async () => {
    const day = (age: number): string =>
      new Date(Date.now() - age).toISOString();
    const row = (id: string, age: number) => ({
      id,
      tokenHash: id.repeat(64),
      label: IPHONE,
      pairedAt: day(age),
      lastSeenAt: day(age),
    });
    const old = REMOTE_DEVICE_OLD_AFTER_MS + 60_000;
    writeFileSync(
      mac.filePath,
      JSON.stringify([
        row('a', old),
        row('b', 60_000),
        row('c', old),
        { ...row('d', old), owner: true },
      ]),
    );

    const { devices } = mac.access.removeOldDevices(['a', 'b', 'd']);

    expect(devices.map(({ id }) => id).sort()).toEqual(['b', 'c', 'd']);
  });
});

it('never tells a phone the number, the key or a hash', async () => {
  const { key, code } = mac;
  const answers: string[] = [];
  const first = await phone.send(HOME, REMOTE_ROUTE_PAIR, { key });
  answers.push(first.body);
  const second = new Phone(mac);
  const paired = await second.send(HOME, REMOTE_ROUTE_PAIR, { key: mac.key });
  answers.push(paired.body);
  const { similar } = JSON.parse(paired.body) as RemotePairedState;
  answers.push((await second.isDevice(HOME, similar[0]!.id)).body);
  answers.push((await second.send(HOME, REMOTE_ROUTE_SESSION)).body);
  answers.push(JSON.stringify(mac.access.state().devices));

  const hashes = readFileSync(mac.filePath, 'utf8').match(/[0-9a-f]{64}/g)!;
  expect(hashes.length).toBeGreaterThan(1);
  for (const secret of [key, code, mac.key, mac.code, ...hashes]) {
    expect(answers.join()).not.toContain(secret);
  }
});
